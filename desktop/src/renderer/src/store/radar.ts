import { create } from 'zustand'
import {
  COVERAGE_SPAN_MILES,
  RADAR_PIXEL_SIZE,
  type LoadStatus,
  type RadarComposite,
  type RadarCoverage,
  type RadarFrame,
  type RadarFreshness,
  type RadarLoop
} from '../../../shared/models'
import { coalesced } from '../../../shared/serial'
import { pixelForCoordinate, projectToMercator, radarExtent } from '../../../shared/projection'
import { buildMapSnapshot } from './mapSnapshot'
import { useSettings } from './settings'

/**
 * Orchestrates fetching + caching the radar composite (NOAA reflectivity layer + base map)
 * and the animated loop used on air. Independent from the weather store.
 */
interface RadarState {
  composite: RadarComposite | null
  status: LoadStatus
  isShowingCachedComposite: boolean
  /**
   * Animated loop for Live Broadcast Output. Stays null (falling back to the static composite)
   * until enough real NOAA frames are ready — never a partially-built loop.
   */
  loop: RadarLoop | null
  isBuildingLoop: boolean

  loadCachedComposite(): Promise<void>
  /**
   * Skips network work unless forced, the location/coverage changed, or the cached radar is
   * older than ~5 minutes.
   */
  refreshRadar(force?: boolean): Promise<void>
  /**
   * Builds or extends the loop. Reuses the existing map whenever the location/coverage hasn't
   * changed (never regenerates it mid-playback) and only fetches frames not already loaded.
   */
  refreshRadarLoop(force?: boolean): Promise<void>
  /** Refreshes only the newest mosaic, reusing the loop's map/frames; cheaper than a rebuild. */
  refreshLatestMosaic(): Promise<void>
}

interface RequestKey {
  latitude: number
  longitude: number
  coverage: RadarCoverage
}

function currentKey(): RequestKey {
  const { latitude, longitude, radarCoverage } = useSettings.getState()
  return { latitude, longitude, coverage: radarCoverage }
}

function sameKey(a: RequestKey | null, b: RequestKey): boolean {
  return !!a && a.latitude === b.latitude && a.longitude === b.longitude && a.coverage === b.coverage
}

const ASPECT_RATIO = RADAR_PIXEL_SIZE.width / RADAR_PIXEL_SIZE.height
const STALE_AFTER_MS = 5 * 60 * 1000
// NOAA publishes a frame roughly every 7 minutes and it reaches the service 6-8 minutes after
// its observation time, so a perfectly healthy feed is routinely 7-15 minutes old.
const RADAR_CURRENT_MS = 15 * 60 * 1000
const RADAR_OUTDATED_MS = 30 * 60 * 1000

/** Whether a stored composite shows the currently configured location and coverage. */
function isCompositeFor(composite: RadarComposite, key: RequestKey): boolean {
  const box = composite.boundingBox
  return (
    composite.coverage === key.coverage &&
    Math.abs((box.west + box.east) / 2 - key.longitude) < 1e-6 &&
    key.latitude > box.south &&
    key.latitude < box.north
  )
}

let lastRequestKey: RequestKey | null = null
let lastLoopRequestKey: RequestKey | null = null

/**
 * Age status of a radar frame, computed from the actual NOAA frame time (not when it was
 * fetched) so a stale cached fetch is never shown as "current".
 */
export function radarFreshness(composite: RadarComposite | null, now = Date.now()): RadarFreshness {
  if (composite?.frameTime == null) return 'unknown'
  const age = now - composite.frameTime
  if (age < RADAR_CURRENT_MS) return 'current'
  if (age < RADAR_OUTDATED_MS) return 'recent'
  return 'outdated'
}

/** True when the loop's most recent data (frame or mosaic) is too old to present as current. */
export function isLoopOutdated(loop: RadarLoop, now = Date.now()): boolean {
  const newestFrame = loop.frames[loop.frames.length - 1]?.frameTime
  const candidates = [newestFrame, loop.latestMosaic?.fetchedAt].filter((t): t is number => t != null)
  if (candidates.length === 0) return true
  return now - Math.max(...candidates) > RADAR_OUTDATED_MS
}

/**
 * Picks roughly the newest 12 timestamps within the last ~60 minutes; falls back to whatever's
 * available if NOAA's cadence is sparser than expected. Never invents a timestamp.
 */
function selectFrameTimes(available: number[]): number[] {
  if (available.length === 0) return []
  const sorted = [...available].sort((a, b) => a - b)
  const windowStart = sorted[sorted.length - 1] - 60 * 60 * 1000
  const capped = sorted.filter((time) => time >= windowStart).slice(-12)
  return capped.length >= 2 ? capped : sorted.slice(-12)
}

export const useRadar = create<RadarState>()((set, get) => {
  async function refreshRadar(force: boolean): Promise<void> {
    const key = currentKey()
    const existing = get().composite
    const isStale = existing ? Date.now() - existing.fetchedAt > STALE_AFTER_MS : true
    if (!force && sameKey(lastRequestKey, key) && !isStale) return

    set({ status: { kind: 'loading' } })
    try {
      const extent = radarExtent(key.latitude, key.longitude, COVERAGE_SPAN_MILES[key.coverage], ASPECT_RATIO)
      const mapTask = buildMapSnapshot(extent.mercator, RADAR_PIXEL_SIZE)
      mapTask.catch(() => undefined) // handled below; avoids an unhandled rejection if radar fails first

      // Look up the actual frame time first so the downloaded image matches what we report:
      // the newest frame covering this extent, else the service-wide latest time.
      const coveringTimes = await window.csw.radar.recentFrameTimes(extent.mercator)
      if (coveringTimes?.length === 0) throw new Error('NOAA radar does not cover this location.')
      const frameTime = coveringTimes?.at(-1) ?? (await window.csw.radar.latestFrameTime())
      const radar = await window.csw.radar.frame(extent.mercator, RADAR_PIXEL_SIZE, frameTime, false)
      if (!radar.ok) throw new Error(radar.error)
      const mapImage = await mapTask

      const composite: RadarComposite = {
        mapImage,
        radarImage: radar.value,
        boundingBox: extent.geo,
        coverage: key.coverage,
        pixelSize: RADAR_PIXEL_SIZE,
        markerPoint: pixelForCoordinate(key.latitude, key.longitude, extent.mercator, RADAR_PIXEL_SIZE),
        frameTime,
        fetchedAt: Date.now()
      }
      set({ composite, isShowingCachedComposite: false, status: { kind: 'updated' } })
      lastRequestKey = key
      void window.csw.radar.saveComposite(composite)
      // Keep the on-air loop on the same location/coverage as the still image.
      if (get().loop && !sameKey(lastLoopRequestKey, key)) void get().refreshRadarLoop()
    } catch (error) {
      // Never fabricate radar: keep the last successful composite if it shows this same area,
      // otherwise surface a real error state rather than radar for somewhere else.
      const previous = get().composite
      if (previous && isCompositeFor(previous, key)) {
        set({ isShowingCachedComposite: true, status: { kind: 'updated' } })
      } else {
        const message = error instanceof Error && error.message ? error.message : 'Radar data is temporarily unavailable.'
        set({ composite: null, isShowingCachedComposite: false, status: { kind: 'error', message } })
      }
    }
  }

  async function buildLoop(force: boolean): Promise<void> {
    const key = currentKey()
    const existingLoop = get().loop
    const needsNewMap = force || !existingLoop || !sameKey(lastLoopRequestKey, key)

    const extent = radarExtent(key.latitude, key.longitude, COVERAGE_SPAN_MILES[key.coverage], ASPECT_RATIO)

    let mapImage: string
    if (needsNewMap) {
      try {
        mapImage = await buildMapSnapshot(extent.mercator, RADAR_PIXEL_SIZE)
      } catch {
        return // keep whatever loop/composite already exists; never show a half-built one
      }
    } else {
      mapImage = existingLoop.mapImage
    }

    const available = await window.csw.radar.recentFrameTimes(extent.mercator)
    if (!available || available.length === 0) return

    const previousFrames = needsNewMap ? [] : existingLoop.frames
    const existingTimes = new Set(previousFrames.map((frame) => frame.frameTime))
    const timesToFetch = needsNewMap ? selectFrameTimes(available) : available.filter((t) => !existingTimes.has(t))
    if (timesToFetch.length === 0) return // nothing new to add

    const fetched = await Promise.all(
      timesToFetch.map(async (frameTime): Promise<RadarFrame | null> => {
        const result = await window.csw.radar.frame(extent.mercator, RADAR_PIXEL_SIZE, frameTime, true)
        return result.ok ? { radarImage: result.value, frameTime } : null
      })
    )

    const combined = [...previousFrames, ...fetched.filter((frame): frame is RadarFrame => frame !== null)]
    const windowedTimes = new Set(selectFrameTimes(combined.map((frame) => frame.frameTime)))
    const frames = combined
      .filter((frame) => windowedTimes.has(frame.frameTime))
      .sort((a, b) => a.frameTime - b.frameTime)

    if (frames.length < 2) return // not enough real observations for a useful animation

    set({
      loop: {
        frames,
        // A mosaic rendered for a different extent must not be carried onto the new map.
        latestMosaic: needsNewMap ? null : (get().loop?.latestMosaic ?? null),
        mapImage,
        boundingBox: extent.geo,
        coverage: key.coverage,
        pixelSize: RADAR_PIXEL_SIZE,
        markerPoint: pixelForCoordinate(key.latitude, key.longitude, extent.mercator, RADAR_PIXEL_SIZE),
        builtAt: Date.now()
      }
    })
    lastLoopRequestKey = key

    void window.csw.radar.pruneFrames(
      frames.map((frame) => frame.frameTime),
      Date.now() - 60 * 60 * 1000
    )
  }

  return {
    composite: null,
    status: { kind: 'idle' },
    isShowingCachedComposite: false,
    loop: null,
    isBuildingLoop: false,

    loadCachedComposite: async () => {
      const cached = await window.csw.radar.loadComposite().catch(() => null)
      if (cached && !get().composite && isCompositeFor(cached, currentKey())) {
        set({ composite: cached, isShowingCachedComposite: true, status: { kind: 'updated' } })
      }
    },

    refreshRadar: coalesced(refreshRadar),

    refreshRadarLoop: async (force = false) => {
      if (get().isBuildingLoop) return
      // A loop built for another location or coverage comes off air right away; the still
      // radar stands in until the new loop is ready.
      if (get().loop && !sameKey(lastLoopRequestKey, currentKey())) set({ loop: null })
      set({ isBuildingLoop: true })
      try {
        await buildLoop(force)
      } catch {
        // keep the existing loop on any unexpected failure
      } finally {
        set({ isBuildingLoop: false })
      }
    },

    refreshLatestMosaic: async () => {
      const loop = get().loop
      if (!loop) return // nothing to attach the mosaic to yet
      const result = await window.csw.radar
        .latestMosaic(projectToMercator(loop.boundingBox), RADAR_PIXEL_SIZE)
        .catch(() => null)
      // If the MapServer fails, the previous mosaic (or none) is kept — historical frames stay on air.
      const current = get().loop
      if (!result?.ok || !current || current.mapImage !== loop.mapImage) return
      set({ loop: { ...current, latestMosaic: { radarImage: result.value, fetchedAt: Date.now() } } })
    }
  }
})
