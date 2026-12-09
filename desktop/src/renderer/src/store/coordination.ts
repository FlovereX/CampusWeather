import { OUTPUT_WINDOW_NAME } from '../../../shared/ipc'
import { playableCount } from '../../../shared/models'
import { useLoopPlayer, useOutput, usePresenterID } from './live'
import { useRadar } from './radar'
import { attachControlInput, useLiveControl } from './rundown'
import { useSettings } from './settings'
import { useWeather } from './weather'

/** Gives the blank output window the same styles and fonts as the control window. */
function prepareOutputDocument(child: Window): void {
  const target = child.document
  target.title = 'Broadcast Output'
  const base = target.createElement('base')
  base.href = document.baseURI
  target.head.append(base)
  for (const node of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
    target.head.append(target.importNode(node, true))
  }
  target.body.className = 'output-body'
}

/** Moves the open output window onto the selected broadcast display. */
export async function placeOutputWindow(): Promise<void> {
  const displayId = useSettings.getState().broadcastDisplayID
  const found = await window.csw.output.place(displayId)
  useOutput.setState({ isFillingDisplay: found && displayId !== 0 })
}

/**
 * Opens the separate Broadcast Output window on the selected display, or brings the existing
 * one forward (re-placing it on the selected display).
 */
export function openOutputWindow(): void {
  const { outputWindow, setOutputWindow } = useOutput.getState()

  if (!outputWindow || outputWindow.closed) {
    const child = window.open('about:blank', OUTPUT_WINDOW_NAME)
    if (!child) return
    prepareOutputDocument(child)
    setOutputWindow(child)
    attachControlInput(child)
    ensureRadarLoopPolling()
  }
  void placeOutputWindow()
}

const AUTO_REFRESH_MS = 10 * 60 * 1000
const LOOP_POLL_MS = 240_000
const MOSAIC_POLL_MS = 180_000

let isPollingLoop = false

/**
 * Starts building the animated radar loop and keeps it and the newest mosaic current for the
 * rest of the session. Begins the first time the operator opens the Live screen or the
 * Broadcast Output, and then continues whichever screen they move to.
 */
export function ensureRadarLoopPolling(): void {
  if (isPollingLoop) return
  isPollingLoop = true
  const { refreshRadarLoop, refreshLatestMosaic } = useRadar.getState()
  void refreshRadarLoop().then(refreshLatestMosaic)
  setInterval(() => void refreshRadarLoop(), LOOP_POLL_MS)
  setInterval(() => void refreshLatestMosaic(), MOSAIC_POLL_MS)
}

let started = false

/**
 * App-wide wiring between stores, independent of which screen is showing, so the on-air
 * output stays correct while the operator works elsewhere in the app.
 */
export function startLiveCoordination(): void {
  if (started) return
  started = true

  window.csw.output.onClosed(() => useOutput.getState().setOutputWindow(null))
  window.csw.output.onFullscreenChanged((isFullscreen) => useOutput.getState().setFullscreen(isFullscreen))
  window.addEventListener('beforeunload', () => useOutput.getState().outputWindow?.close())
  attachControlInput(window)

  // Keeps weather, alerts, and radar current through a show without anyone clicking Refresh.
  // Manual overrides survive each refresh; a failed one leaves the last good data in place.
  setInterval(() => {
    void useWeather
      .getState()
      .refresh()
      .then(() => useRadar.getState().refreshRadar())
  }, AUTO_REFRESH_MS)

  useWeather.subscribe((state, previous) => {
    if (state.alerts === previous.alerts) return
    useOutput.getState().refreshOnAirAlert(state.alerts)

    // Flag alerts that appear after the first load for this location; the ones already active
    // at launch are shown by the sidebar count instead.
    const pending = useLiveControl.getState().pendingNewAlert
    const previousIDs = new Set(previous.alerts.map((alert) => alert.id))
    const newlyAppeared = previous.lastUpdated === null ? undefined : state.alerts.find((alert) => !previousIDs.has(alert.id))
    if (newlyAppeared) {
      useLiveControl.setState({ pendingNewAlert: newlyAppeared })
    } else if (pending) {
      // Keep the banner in step with the feed: updated wording, or gone once the alert ends.
      useLiveControl.setState({ pendingNewAlert: state.alerts.find((alert) => alert.id === pending.id) ?? null })
    }
  })

  useRadar.subscribe((state, previous) => {
    if (state.loop !== previous.loop) {
      useLoopPlayer.getState().updateFrameCount(state.loop ? playableCount(state.loop) : 0)
    }
  })

  useOutput.subscribe((state, previous) => {
    const wentToCurrent = previous.currentGraphic === 'standby' && state.currentGraphic === 'current'
    if (wentToCurrent && useSettings.getState().autoPresenterID) {
      usePresenterID.getState().showTemporarily()
    }
  })
}
