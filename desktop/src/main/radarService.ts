import { app } from 'electron'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Result } from '../shared/ipc'
import type { MercatorBoundingBox, PixelSize, RadarComposite } from '../shared/models'
import { HttpStatusError, httpGet, pngDataUrl } from './http'

// Talks to NOAA's public MRMS base-reflectivity services (GeoServer WMS and ArcGIS REST) and the base-map
// tile server. Kept separate from the forecast API: it's a different NOAA system (GIS imagery).

const IMAGE_SERVER =
  'https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity_time/ImageServer'
// Non-time-enabled "current mosaic" service; NOAA documents ~5 minute updates and it can be
// fresher than the timestamped ImageServer, which is why both are used together.
const CURRENT_MAP_SERVER =
  'https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity/MapServer'

// NOAA's GeoServer, the source behind radar.weather.gov: the same MRMS reflectivity product as a
// time-enabled WMS layer, updated about every two minutes. Continental U.S. only.
const CONUS_WMS = 'https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows'
const CONUS_WMS_LAYER = 'conus_bref_qcd'

/** NOAA's documented field for this service; used only if the live metadata lookup fails. */
const FALLBACK_TIME_FIELD = 'idp_validtime'

/**
 * Base-map tile source. Any standard XYZ raster tile server works here; attribution for the
 * chosen source must be kept on the radar graphic (see MAP_ATTRIBUTION in the renderer).
 */
const MAP_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
// OpenStreetMap's tile usage policy allows at most two simultaneous connections.
const TILE_CONCURRENCY = 2

function cacheDir(...parts: string[]): string {
  return join(app.getPath('userData'), 'cache', ...parts)
}

function withQuery(base: string, params: Record<string, string>): string {
  return `${base}?${new URLSearchParams(params).toString()}`
}

function debugLog(message: string): void {
  if (!app.isPackaged) console.log(`[RadarService] ${message}`)
}

async function fetchServiceInfo(): Promise<any> {
  const response = await httpGet(withQuery(IMAGE_SERVER, { f: 'json' }))
  return response.json()
}

/**
 * Reads `timeInfo.startTimeField` from the service's own metadata so a future NOAA schema
 * change doesn't silently break frame discovery; falls back to the documented field name.
 */
async function resolveTimeField(): Promise<string> {
  try {
    const field = (await fetchServiceInfo())?.timeInfo?.startTimeField
    if (typeof field === 'string' && field.length > 0) return field
  } catch {
    // fall through
  }
  debugLog(`Time field metadata lookup failed; using fallback '${FALLBACK_TIME_FIELD}'`)
  return FALLBACK_TIME_FIELD
}

/**
 * Real per-frame timestamps from the mosaic's raster catalog, deduplicated and sorted
 * oldest-to-newest. Only rasters covering `bbox` are considered: the catalog mixes regions
 * (CONUS, Alaska, Hawaii, ...) that each have their own observation times. An empty array
 * means NOAA has no radar for this area; null means discovery itself failed. Never returns an
 * invented timestamp.
 */
async function fetchImageServerFrameTimes(bbox: MercatorBoundingBox, limit = 40): Promise<number[] | null> {
  const timeField = await resolveTimeField()
  try {
    const response = await httpGet(
      withQuery(`${IMAGE_SERVER}/query`, {
        where: '1=1',
        outFields: timeField,
        returnGeometry: 'false',
        orderByFields: `${timeField} DESC`,
        resultRecordCount: String(limit),
        geometry: `${bbox.minX},${bbox.minY},${bbox.maxX},${bbox.maxY}`,
        geometryType: 'esriGeometryEnvelope',
        inSR: '3857',
        spatialRel: 'esriSpatialRelIntersects',
        f: 'json'
      })
    )
    const decoded = (await response.json()) as { features?: { attributes?: Record<string, unknown> }[] }
    if (!Array.isArray(decoded.features)) throw new Error('unexpected response')
    // The service adds its object ID to every row, so the time must be read by field name.
    const times = decoded.features
      .map((feature) => feature.attributes?.[timeField])
      .filter((value): value is number => typeof value === 'number')
    const unique = [...new Set(times)].sort((a, b) => a - b)
    debugLog(`Found ${unique.length} radar frames`)
    return unique
  } catch {
    debugLog('Radar frame discovery failed; falling back to static radar')
    return null
  }
}

type FrameSource = 'wms' | 'imageServer'

/** Which service each discovered frame time came from, so its image is requested from the same one. */
const frameSources = new Map<number, FrameSource>()

/** Reads the frame times and coverage area that a WMS capabilities document advertises for its layer. */
export function parseWmsCapabilities(xml: string): { times: number[]; bounds: number[] | null } {
  const dimension = /<Dimension[^>]*name="time"[^>]*>([^<]*)</i.exec(xml)?.[1] ?? ''
  const times = dimension
    .split(',')
    .map((value) => Date.parse(value.trim()))
    .filter((time) => Number.isFinite(time))
  const bound = (tag: string): number => Number(new RegExp(`<${tag}>([^<]+)</${tag}>`).exec(xml)?.[1])
  const bounds = ['westBoundLongitude', 'southBoundLatitude', 'eastBoundLongitude', 'northBoundLatitude'].map(bound)
  return {
    times: [...new Set(times)].sort((a, b) => a - b),
    bounds: bounds.every((value) => Number.isFinite(value)) ? bounds : null
  }
}

const MERCATOR_RADIUS = 6378137

/** Frame times from the WMS layer, or null if it is unavailable or doesn't cover the extent. */
async function fetchWmsFrameTimes(bbox: MercatorBoundingBox): Promise<number[] | null> {
  try {
    const response = await httpGet(withQuery(CONUS_WMS, { service: 'WMS', version: '1.3.0', request: 'GetCapabilities' }))
    const { times, bounds } = parseWmsCapabilities(await response.text())
    if (bounds) {
      const centerX = (bbox.minX + bbox.maxX) / 2
      const centerY = (bbox.minY + bbox.maxY) / 2
      const longitude = (centerX / MERCATOR_RADIUS) * (180 / Math.PI)
      const latitude = (2 * Math.atan(Math.exp(centerY / MERCATOR_RADIUS)) - Math.PI / 2) * (180 / Math.PI)
      const [west, south, east, north] = bounds
      if (longitude < west || longitude > east || latitude < south || latitude > north) return null
    }
    return times.length > 0 ? times : null
  } catch {
    return null
  }
}

/**
 * Real observation times of the radar frames covering `bbox`, oldest to newest. NOAA publishes
 * the same radar through two services that can stall independently, so both are asked and
 * whichever has the newer data is used. An empty array means NOAA has no radar for this area;
 * null means discovery failed. Never returns an invented timestamp.
 */
export async function fetchRecentFrameTimes(bbox: MercatorBoundingBox): Promise<number[] | null> {
  const [wms, imageServer] = await Promise.all([fetchWmsFrameTimes(bbox), fetchImageServerFrameTimes(bbox)])
  const newest = (times: number[] | null): number => times?.at(-1) ?? -Infinity
  const useWms = newest(wms) >= newest(imageServer) && wms !== null
  const chosen = useWms ? wms : imageServer
  debugLog(`Frame source: ${useWms ? 'WMS' : 'ImageServer'} (${chosen?.length ?? 'no'} frames)`)

  if (chosen) {
    for (const time of chosen) frameSources.set(time, useWms ? 'wms' : 'imageServer')
    // Bounded: forget times that have aged out of anything a loop could use.
    const cutoff = Date.now() - 6 * 60 * 60 * 1000
    for (const time of frameSources.keys()) {
      if (time < cutoff && !chosen.includes(time)) frameSources.delete(time)
    }
  }
  return chosen
}

/**
 * The actual data time of the most recent radar frame, from the service's time extent
 * metadata (no imagery downloaded). Null if it can't be determined, so callers can honestly
 * show "Radar time unavailable" instead of guessing.
 */
export async function fetchLatestFrameTime(): Promise<number | null> {
  try {
    const extent = (await fetchServiceInfo())?.timeInfo?.timeExtent
    return Array.isArray(extent) && extent.length === 2 && typeof extent[1] === 'number' ? extent[1] : null
  } catch {
    return null
  }
}

function exportParams(bbox: MercatorBoundingBox, size: PixelSize): Record<string, string> {
  return {
    bbox: `${bbox.minX},${bbox.minY},${bbox.maxX},${bbox.maxY}`,
    bboxSR: '3857',
    imageSR: '3857',
    size: `${Math.trunc(size.width)},${Math.trunc(size.height)}`,
    format: 'png32',
    transparent: 'true',
    f: 'image'
  }
}

async function fetchImage(url: string): Promise<Buffer> {
  let response: Response
  try {
    response = await httpGet(url, undefined, 30_000)
  } catch (error) {
    if (error instanceof HttpStatusError) {
      throw new Error(`The radar service returned HTTP error ${error.status}.`)
    }
    throw new Error('The radar service returned an unexpected response.')
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  // ArcGIS reports some failures as a JSON body with HTTP 200; only accept a real PNG.
  if (bytes.length < 8 || bytes.readUInt32BE(0) !== 0x89504e47) {
    throw new Error('The radar service returned no image data.')
  }
  return bytes
}

async function toResult(work: () => Promise<Buffer>): Promise<Result<string>> {
  try {
    return { ok: true, value: pngDataUrl(await work()) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Radar data is temporarily unavailable.' }
  }
}

// MARK: - Frame cache

// Frames are cached per timestamp *and* extent, so changing coverage or location can never
// replay a frame that was rendered for a different area.
function frameCachePath(bbox: MercatorBoundingBox, size: PixelSize, time: number, source: FrameSource): string {
  const extent = createHash('sha256')
    .update(JSON.stringify([source, bbox.minX, bbox.minY, bbox.maxX, bbox.maxY, size.width, size.height]))
    .digest('hex')
    .slice(0, 12)
  return join(cacheDir('radar-frames'), `${Math.trunc(time)}_${extent}.png`)
}

/**
 * Fetches a reflectivity frame as transparent PNG for the given Web Mercator extent. Pass the
 * frame time so the image matches the timestamp shown to the viewer; null requests the
 * service's most recent frame.
 */
export function fetchReflectivityFrame(
  bbox: MercatorBoundingBox,
  size: PixelSize,
  time: number | null,
  useCache: boolean
): Promise<Result<string>> {
  return toResult(async () => {
    const source: FrameSource = (time !== null && frameSources.get(time)) || 'imageServer'
    const cachePath = useCache && time !== null ? frameCachePath(bbox, size, time, source) : null
    if (cachePath) {
      try {
        return await readFile(cachePath)
      } catch {
        // not cached yet
      }
    }

    let bytes: Buffer
    if (source === 'wms' && time !== null) {
      bytes = await fetchImage(
        withQuery(CONUS_WMS, {
          service: 'WMS',
          version: '1.3.0',
          request: 'GetMap',
          layers: CONUS_WMS_LAYER,
          styles: '',
          format: 'image/png',
          transparent: 'true',
          crs: 'EPSG:3857',
          bbox: `${bbox.minX},${bbox.minY},${bbox.maxX},${bbox.maxY}`,
          width: String(Math.trunc(size.width)),
          height: String(Math.trunc(size.height)),
          time: new Date(time).toISOString()
        })
      )
    } else {
      const params = { ...exportParams(bbox, size), interpolation: 'RSP_BilinearInterpolation' }
      bytes = await fetchImage(
        withQuery(`${IMAGE_SERVER}/exportImage`, time === null ? params : { ...params, time: String(Math.trunc(time)) })
      )
    }

    if (cachePath) {
      await mkdir(dirname(cachePath), { recursive: true })
        .then(() => writeFile(cachePath, bytes))
        .catch(() => undefined)
    }
    return bytes
  })
}

/**
 * Fetches the MapServer's newest mosaic for the same extent as the historical loop. This
 * service is NOT time-enabled, so there is no reliable observation timestamp for the image —
 * callers must never label it with an invented time.
 */
export function fetchLatestMosaic(bbox: MercatorBoundingBox, size: PixelSize): Promise<Result<string>> {
  return toResult(() => fetchImage(withQuery(`${CURRENT_MAP_SERVER}/export`, exportParams(bbox, size))))
}

/** Deletes cached frames that are both older than `olderThan` and not in `keepTimes`. */
export async function pruneFrames(keepTimes: number[], olderThan: number): Promise<void> {
  const keep = new Set(keepTimes.map((time) => Math.trunc(time)))
  const directory = cacheDir('radar-frames')
  const names = await readdir(directory).catch(() => [] as string[])
  for (const name of names) {
    const time = Number(name.split('_')[0])
    if (Number.isFinite(time) && time < olderThan && !keep.has(time)) {
      await rm(join(directory, name), { force: true }).catch(() => undefined)
    }
  }
}

// MARK: - Composite cache

function compositePath(): string {
  return join(cacheDir(), 'radar_composite.json')
}

/** The latest successful radar composite, so it survives relaunches. */
export async function loadComposite(): Promise<RadarComposite | null> {
  try {
    const composite = JSON.parse(await readFile(compositePath(), 'utf8')) as RadarComposite
    return typeof composite?.mapImage === 'string' && typeof composite.fetchedAt === 'number' ? composite : null
  } catch {
    return null
  }
}

export async function saveComposite(composite: RadarComposite): Promise<void> {
  try {
    await mkdir(cacheDir(), { recursive: true })
    await writeFile(compositePath(), JSON.stringify(composite))
  } catch {
    // The cache is an optimization; failing to write it must never surface to the operator.
  }
}

// MARK: - Base-map tiles

let activeTileFetches = 0
const tileQueue: (() => void)[] = []

async function withTileSlot<T>(work: () => Promise<T>): Promise<T> {
  if (activeTileFetches >= TILE_CONCURRENCY) {
    await new Promise<void>((resolve) => tileQueue.push(resolve))
  }
  activeTileFetches++
  try {
    return await work()
  } finally {
    activeTileFetches--
    tileQueue.shift()?.()
  }
}

/** One base-map tile, served from the disk cache when fresh. Null if it can't be obtained. */
export async function fetchMapTile(z: number, x: number, y: number): Promise<Uint8Array | null> {
  const count = 2 ** z
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 19 || x < 0 || y < 0 || x >= count || y >= count) {
    return null
  }
  const path = join(cacheDir('tiles'), String(z), String(x), `${y}.png`)

  let stale: Buffer | null = null
  try {
    const info = await stat(path)
    const bytes = await readFile(path)
    if (Date.now() - info.mtimeMs < TILE_MAX_AGE_MS) return bytes
    stale = bytes
  } catch {
    // not cached yet
  }

  try {
    const url = MAP_TILE_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))
    const bytes = await withTileSlot(async () => Buffer.from(await (await httpGet(url)).arrayBuffer()))
    if (bytes.length === 0) return stale
    await mkdir(dirname(path), { recursive: true })
      .then(() => writeFile(path, bytes))
      .catch(() => undefined)
    return bytes
  } catch {
    // An expired tile is still a correct map; better than failing the whole snapshot.
    return stale
  }
}
