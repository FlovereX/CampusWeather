import { OUTPUT_WINDOW_NAME } from '../../../shared/ipc'
import { playableCount } from '../../../shared/models'
import { useLoopPlayer, useOutput, usePresenterID } from './live'
import { useRadar } from './radar'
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
  }
  void placeOutputWindow()
}

const AUTO_REFRESH_MS = 10 * 60 * 1000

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

  // Keeps weather, alerts, and radar current through a show without anyone clicking Refresh.
  // Manual overrides survive each refresh; a failed one leaves the last good data in place.
  setInterval(() => {
    void useWeather
      .getState()
      .refresh()
      .then(() => useRadar.getState().refreshRadar())
  }, AUTO_REFRESH_MS)

  useWeather.subscribe((state, previous) => {
    if (state.alerts !== previous.alerts) useOutput.getState().refreshOnAirAlert(state.alerts)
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
