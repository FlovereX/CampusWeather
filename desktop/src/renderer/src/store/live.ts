import { create } from 'zustand'
import {
  FRAME_INTERVAL_MS,
  TRANSITION_SECONDS,
  type LiveGraphic,
  type PlaybackSpeed,
  type WeatherAlert
} from '../../../shared/models'
import { useSettings } from './settings'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Long enough for the browser to commit a starting style before a CSS transition begins.
const STYLE_COMMIT_MS = 34

// MARK: - Broadcast output

/**
 * State of the on-air output. The Broadcast Output window and the operator's ON AIR preview
 * both render from this, so they can never disagree about what's on air.
 */
interface OutputState {
  /** The separate output window's `window` object while it is open. */
  outputWindow: Window | null
  isFullscreen: boolean
  /** True while the output is parked edge to edge on a dedicated display. */
  isFillingDisplay: boolean
  /** The settled "on air" graphic. Only updates once a transition finishes. */
  currentGraphic: LiveGraphic
  onAirAlert: WeatherAlert | null
  isTransitioning: boolean
  /** Top rendering layer — updates immediately so operator button highlighting feels responsive. */
  incomingGraphic: LiveGraphic
  /** Bottom rendering layer during a transition; null when idle. */
  outgoingGraphic: LiveGraphic | null
  incomingOpacity: number
  outgoingOpacity: number
  blackOverlayOpacity: number
  /** CSS transition time for the opacity values above; 0 applies them instantly. */
  fadeSeconds: number

  /**
   * Switches the output using the configured transition. Taking Alert requires a real active
   * alert; it never manufactures one. If a transition is already running, the request is
   * queued (only the latest survives rapid clicking) and applied once it finishes.
   */
  take(graphic: LiveGraphic, alert?: WeatherAlert | null): void
  /**
   * Keeps the pinned on-air alert's content live while it's still active; freezes at the last
   * known state instead of going blank if it later drops out of the active alerts feed.
   */
  refreshOnAirAlert(alerts: WeatherAlert[]): void
  setOutputWindow(outputWindow: Window | null): void
  setFullscreen(isFullscreen: boolean): void
}

let pendingRequest: { graphic: LiveGraphic; alert: WeatherAlert | null } | null = null

export const useOutput = create<OutputState>()((set, get) => {
  async function runTransition(graphic: LiveGraphic): Promise<void> {
    const { graphicTransition, transitionDuration } = useSettings.getState()
    const milliseconds = TRANSITION_SECONDS[transitionDuration] * 1000

    set({
      isTransitioning: true,
      outgoingGraphic: get().incomingGraphic,
      incomingGraphic: graphic,
      outgoingOpacity: 1,
      incomingOpacity: 0,
      blackOverlayOpacity: 0,
      fadeSeconds: 0
    })
    await sleep(STYLE_COMMIT_MS)

    if (graphicTransition === 'fadeThroughBlack') {
      const half = milliseconds / 2
      set({ blackOverlayOpacity: 1, fadeSeconds: half / 1000 })
      await sleep(half)
      // The swap happens while fully black, so it's never visible.
      set({ outgoingOpacity: 0, incomingOpacity: 1, fadeSeconds: 0 })
      await sleep(STYLE_COMMIT_MS)
      set({ blackOverlayOpacity: 0, fadeSeconds: half / 1000 })
      await sleep(half)
    } else {
      set({ outgoingOpacity: 0, incomingOpacity: 1, fadeSeconds: milliseconds / 1000 })
      await sleep(milliseconds)
    }

    set({
      currentGraphic: graphic,
      outgoingGraphic: null,
      outgoingOpacity: 0,
      incomingOpacity: 1,
      blackOverlayOpacity: 0,
      fadeSeconds: 0,
      isTransitioning: false
    })

    const pending = pendingRequest
    pendingRequest = null
    if (pending && pending.graphic !== graphic) begin(pending.graphic, pending.alert)
  }

  function begin(graphic: LiveGraphic, alert: WeatherAlert | null): void {
    if (graphic === 'alert' && alert) set({ onAirAlert: alert })

    if (useSettings.getState().graphicTransition === 'cut') {
      set({
        currentGraphic: graphic,
        incomingGraphic: graphic,
        outgoingGraphic: null,
        outgoingOpacity: 0,
        incomingOpacity: 1,
        blackOverlayOpacity: 0,
        fadeSeconds: 0
      })
      return
    }
    void runTransition(graphic)
  }

  return {
    outputWindow: null,
    isFullscreen: false,
    isFillingDisplay: false,
    currentGraphic: 'standby',
    onAirAlert: null,
    isTransitioning: false,
    incomingGraphic: 'standby',
    outgoingGraphic: null,
    incomingOpacity: 1,
    outgoingOpacity: 0,
    blackOverlayOpacity: 0,
    fadeSeconds: 0,

    take: (graphic, alert = null) => {
      if (graphic === 'alert' && !alert) return
      const resolvedAlert = graphic === 'alert' ? alert : null

      if (get().isTransitioning) {
        pendingRequest = { graphic, alert: resolvedAlert }
        return
      }
      if (graphic === get().currentGraphic) return
      begin(graphic, resolvedAlert)
    },

    refreshOnAirAlert: (alerts) => {
      const onAir = get().onAirAlert
      const updated = onAir && alerts.find((alert) => alert.id === onAir.id)
      if (updated && updated !== onAir) set({ onAirAlert: updated })
    },

    setOutputWindow: (outputWindow) =>
      set(outputWindow ? { outputWindow } : { outputWindow: null, isFullscreen: false, isFillingDisplay: false }),
    setFullscreen: (isFullscreen) => set({ isFullscreen })
  }
})

// MARK: - Presenter ID

const PRESENTER_FADE_MS = 300

/**
 * Drives the presenter identification lower-third's show/hide animation independently of
 * whatever weather graphic transition is happening underneath it.
 */
interface PresenterIDState {
  isMounted: boolean
  /** 0 = fully hidden, 1 = fully shown. */
  progress: number
  show(): void
  hide(): void
  /** Shows the lower-third, holds it briefly, then fades it out on its own (Auto Presenter ID). */
  showTemporarily(holdMs?: number): void
}

const presenterTimers: { commit?: ReturnType<typeof setTimeout>; unmount?: ReturnType<typeof setTimeout>; hold?: ReturnType<typeof setTimeout> } = {}

function clearPresenterTimers(): void {
  clearTimeout(presenterTimers.commit)
  clearTimeout(presenterTimers.unmount)
  clearTimeout(presenterTimers.hold)
}

export const usePresenterID = create<PresenterIDState>()((set, get) => ({
  isMounted: false,
  progress: 0,

  show: () => {
    clearPresenterTimers()
    if (get().isMounted) {
      set({ progress: 1 })
      return
    }
    set({ isMounted: true, progress: 0 })
    presenterTimers.commit = setTimeout(() => set({ progress: 1 }), STYLE_COMMIT_MS)
  },

  hide: () => {
    clearPresenterTimers()
    set({ progress: 0 })
    presenterTimers.unmount = setTimeout(() => {
      if (get().progress === 0) set({ isMounted: false })
    }, PRESENTER_FADE_MS)
  },

  showTemporarily: (holdMs = 4500) => {
    get().show()
    presenterTimers.hold = setTimeout(() => get().hide(), holdMs)
  }
}))

// MARK: - Radar loop playback

const LATEST_FRAME_HOLD_MS = 2000

/**
 * Drives radar loop playback for Live Broadcast Output: advances through loaded frames on a
 * timer, holding the newest frame longer. Never triggers any network activity itself.
 */
interface LoopPlayerState {
  currentFrameIndex: number
  speed: PlaybackSpeed
  isPlaying: boolean
  /** Called whenever the loop's frame count changes; clamps the index and (re)starts playback. */
  updateFrameCount(count: number): void
  setSpeed(speed: PlaybackSpeed): void
  play(): void
  pause(): void
  restart(): void
  jumpToLatest(): void
}

let frameCount = 0
let playbackTimer: ReturnType<typeof setTimeout> | null = null

export const useLoopPlayer = create<LoopPlayerState>()((set, get) => {
  function stopTimer(): void {
    if (playbackTimer) clearTimeout(playbackTimer)
    playbackTimer = null
  }

  function scheduleNext(): void {
    stopTimer()
    const state = get()
    if (!state.isPlaying || frameCount <= 0) return
    const isLatestFrame = state.currentFrameIndex === frameCount - 1
    playbackTimer = setTimeout(
      () => {
        set({ currentFrameIndex: frameCount > 0 ? (get().currentFrameIndex + 1) % frameCount : 0 })
        scheduleNext()
      },
      isLatestFrame ? LATEST_FRAME_HOLD_MS : FRAME_INTERVAL_MS[state.speed]
    )
  }

  return {
    currentFrameIndex: 0,
    speed: 'normal',
    isPlaying: true,

    updateFrameCount: (count) => {
      frameCount = count
      if (get().currentFrameIndex >= count) set({ currentFrameIndex: Math.max(0, count - 1) })
      if (get().isPlaying && count > 0) scheduleNext()
    },
    setSpeed: (speed) => set({ speed }),
    play: () => {
      if (get().isPlaying) return
      set({ isPlaying: true })
      scheduleNext()
    },
    pause: () => {
      set({ isPlaying: false })
      stopTimer()
    },
    restart: () => {
      set({ currentFrameIndex: 0 })
      if (get().isPlaying) scheduleNext()
    },
    jumpToLatest: () => {
      set({ currentFrameIndex: Math.max(0, frameCount - 1) })
      if (get().isPlaying) scheduleNext()
    }
  }
})
