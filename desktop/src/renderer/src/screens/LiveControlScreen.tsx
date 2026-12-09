import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Keyboard, TriangleAlert, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { formatShortTime } from '../../../shared/formatting'
import type { DisplayInfo } from '../../../shared/ipc'
import {
  DISPLAY_NAMES,
  LIVE_GRAPHIC_NAMES,
  PLAYBACK_SPEEDS,
  playableFrame,
  RUNDOWN_PRESETS,
  type LiveGraphic,
  type WeatherAlert
} from '../../../shared/models'
import { GraphicPreview, Modal, Panel, Segmented, Toggle } from '../components/ui'
import { AlertGraphic } from '../graphics/Graphics'
import { LiveGraphicContent, LivePresenterOverlay } from '../graphics/Live'
import { openOutputWindow } from '../store/coordination'
import { useLoopPlayer, useOutput, usePresenterID } from '../store/live'
import { isLoopOutdated, useRadar } from '../store/radar'
import { graphicSettings, selectedPresenter, useSettings } from '../store/settings'
import { useWeather } from '../store/weather'

const LOOP_POLL_MS = 240_000
const MOSAIC_POLL_MS = 180_000

const GRAPHIC_BUTTONS: LiveGraphic[] = ['standby', 'current', 'today', 'hourly', 'radar', 'sevenDay', 'alert']

const NEXT_KEYS: Record<string, string> = {
  ' ': 'Space',
  Enter: 'Enter',
  ArrowRight: 'Right Arrow',
  PageDown: 'Page Down'
}
const BACK_KEYS: Record<string, string> = { ArrowLeft: 'Left Arrow', PageUp: 'Page Up' }
const DIRECT_KEYS: Record<string, LiveGraphic> = {
  '1': 'current',
  '2': 'today',
  '3': 'hourly',
  '4': 'radar',
  '5': 'sevenDay',
  '6': 'alert',
  '0': 'standby'
}

/** True while a text-entry control has keyboard focus, so rundown shortcuts never hijack typing. */
function isEditingText(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'button'].includes(target.type)
  return target.isContentEditable || ['TEXTAREA', 'SELECT'].includes(target.tagName)
}

export function useDisplays(): DisplayInfo[] {
  const [displays, setDisplays] = useState<DisplayInfo[]>([])
  useEffect(() => {
    const load = (): void => void window.csw.displays.list().then(setDisplays)
    load()
    return window.csw.displays.onChanged(load)
  }, [])
  return displays
}

export function LiveControlScreen(): ReactNode {
  const settings = useSettings()
  const alerts = useWeather((state) => state.alerts)
  const radar = useRadar()
  const player = useLoopPlayer()
  const output = useOutput()
  const presenterID = usePresenterID()
  const displays = useDisplays()

  const [pendingNewAlert, setPendingNewAlert] = useState<WeatherAlert | null>(null)
  const [showAlertPreview, setShowAlertPreview] = useState(false)
  const [lastControlKey, setLastControlKey] = useState<string | null>(null)
  const [isAppActive, setAppActive] = useState(document.hasFocus())
  const knownAlertIDs = useRef(new Set(alerts.map((alert) => alert.id)))

  // Surface alerts that appear while the operator is on this screen.
  useEffect(() => {
    const newlyAppeared = alerts.find((alert) => !knownAlertIDs.current.has(alert.id))
    if (newlyAppeared) setPendingNewAlert(newlyAppeared)
    knownAlertIDs.current = new Set(alerts.map((alert) => alert.id))
  }, [alerts])

  // Keep the radar loop and newest mosaic current while the operator is running the show.
  useEffect(() => {
    const { refreshRadarLoop, refreshLatestMosaic } = useRadar.getState()
    void refreshRadarLoop().then(refreshLatestMosaic)
    const loopTimer = setInterval(() => void refreshRadarLoop(), LOOP_POLL_MS)
    const mosaicTimer = setInterval(() => void refreshLatestMosaic(), MOSAIC_POLL_MS)
    return () => {
      clearInterval(loopTimer)
      clearInterval(mosaicTimer)
    }
  }, [])

  const take = useCallback((graphic: LiveGraphic, specificAlert?: WeatherAlert) => {
    if (graphic === 'alert') {
      const alert = specificAlert ?? useWeather.getState().alerts[0]
      if (alert) useOutput.getState().take('alert', alert)
    } else {
      useOutput.getState().take(graphic)
    }
  }, [])

  /**
   * The single canonical rundown used by NEXT/BACK, keyboard shortcuts, and clicker input.
   * Built from the operator's saved order + enable toggles, filtered by real data availability
   * (Alert only when an active alert exists). The on-air item is always kept in even if it was
   * just disabled, so disabling it never cuts away — it drops out once the operator moves on.
   */
  const effectiveRundown = useCallback((): LiveGraphic[] => {
    const { rundownOrder, rundownEnabled } = useSettings.getState()
    const current = useOutput.getState().currentGraphic
    const hasActiveAlert = useWeather.getState().alerts.length > 0
    return rundownOrder.filter((graphic) => {
      if (graphic === current) return true
      if (!rundownEnabled.includes(graphic)) return false
      return graphic === 'alert' ? hasActiveAlert : true
    })
  }, [])

  const rundownTarget = useCallback(
    (step: 1 | -1): LiveGraphic => {
      const rundown = effectiveRundown()
      const index = rundown.indexOf(useOutput.getState().currentGraphic)
      if (index === -1) return rundown[0] ?? 'current'
      return rundown[(index + step + rundown.length) % rundown.length]
    },
    [effectiveRundown]
  )

  const outputWindow = output.outputWindow

  // Clicker / keyboard control. Presentation clickers send Page Up/Down or arrow keys.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || isEditingText(event.target)) return
      if (document.querySelector('.modal-backdrop, .setup-overlay')) return
      const direct = DIRECT_KEYS[event.key]
      const label = NEXT_KEYS[event.key] ?? BACK_KEYS[event.key]
      if (!direct && !label) return

      event.preventDefault()
      // A focused button or switch would otherwise also activate on Space/Enter and act twice.
      if (event.target instanceof HTMLElement && event.target !== document.body) event.target.blur()

      if (direct) {
        take(direct)
      } else {
        setLastControlKey(label)
        take(rundownTarget(event.key in NEXT_KEYS ? 1 : -1))
      }
    }
    // The clicker must keep working if the operator clicks on the output window, so both
    // windows are listened to and either one having focus counts as active.
    const windows = outputWindow && !outputWindow.closed ? [window, outputWindow] : [window]
    const updateActive = (): void => setAppActive(windows.some((w) => !w.closed && w.document.hasFocus()))
    const onBlur = (): void => void setTimeout(updateActive, 50)
    updateActive()
    for (const w of windows) {
      w.addEventListener('keydown', onKeyDown)
      w.addEventListener('focus', updateActive)
      w.addEventListener('blur', onBlur)
    }
    return () => {
      for (const w of windows) {
        w.removeEventListener('keydown', onKeyDown)
        w.removeEventListener('focus', updateActive)
        w.removeEventListener('blur', onBlur)
      }
    }
  }, [take, rundownTarget, outputWindow])

  const presenter = selectedPresenter(settings)
  const nextName = LIVE_GRAPHIC_NAMES[rundownTarget(1)]
  const isOutputOpen = output.outputWindow !== null
  const isBroadcastDisplayUnavailable =
    settings.broadcastDisplayID !== 0 &&
    displays.length > 0 &&
    !displays.some((display) => display.id === settings.broadcastDisplayID)

  let radarFrameText: string | null = null
  if (radar.loop) {
    const frame = playableFrame(radar.loop, player.currentFrameIndex)
    if (frame?.kind === 'historical') radarFrameText = formatShortTime(frame.frame.frameTime)
    if (frame?.kind === 'latestMosaic') radarFrameText = 'LATEST'
  } else if (radar.composite?.frameTime != null) {
    radarFrameText = formatShortTime(radar.composite.frameTime)
  }

  const newestFrame = radar.loop?.frames[radar.loop.frames.length - 1]?.frameTime
  const previewAlert = pendingNewAlert ?? alerts[0]

  return (
    <div className="stack-24">
      <header>
        <h1>{settings.schoolDisplayName}</h1>
        <p className="eyebrow">LIVE WEATHER CONTROL</p>
      </header>

      {pendingNewAlert && (
        <div className="alert-banner row gap-16">
          <div>
            <h3 className="bad">NEW WEATHER ALERT</h3>
            <div className="strong">{pendingNewAlert.event}</div>
          </div>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => setShowAlertPreview(true)}>
            PREVIEW ALERT
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              take('alert', pendingNewAlert)
              setPendingNewAlert(null)
            }}
          >
            TAKE ALERT
          </button>
          <button type="button" className="btn icon" aria-label="Dismiss" onClick={() => setPendingNewAlert(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      <div className="row top gap-32">
        <div className="stack-8 on-air">
          <h3 className="bad">ON AIR</h3>
          <GraphicPreview maxWidth={640}>
            <LiveGraphicContent graphic={output.currentGraphic} onAirAlert={output.onAirAlert} />
            <LivePresenterOverlay />
          </GraphicPreview>
          <div className={`title-3 strong ${output.isTransitioning ? 'warn' : ''}`}>
            {output.isTransitioning
              ? `TRANSITIONING → ${LIVE_GRAPHIC_NAMES[output.incomingGraphic]}`
              : `ON AIR: ${LIVE_GRAPHIC_NAMES[output.currentGraphic]}`}
          </div>
          {output.currentGraphic === 'radar' && radarFrameText && (
            <div className="strong secondary">RADAR FRAME: {radarFrameText}</div>
          )}
        </div>

        <div className="stack-8">
          <h3 className="secondary">NEXT</h3>
          <div className="next-name">{nextName}</div>
          <div className="secondary">NEXT: {nextName}</div>
        </div>
      </div>

      <section className="stack-8">
        <h3>GRAPHICS</h3>
        <div className="grid-4">
          {GRAPHIC_BUTTONS.map((graphic) => (
            <button
              key={graphic}
              type="button"
              className={`btn take ${output.incomingGraphic === graphic ? 'on-air' : ''}`}
              disabled={graphic === 'alert' && alerts.length === 0}
              onClick={() => take(graphic)}
            >
              {LIVE_GRAPHIC_NAMES[graphic]}
            </button>
          ))}
        </div>
      </section>

      <Panel className="stack-12">
        <h3>PRESENTER</h3>
        <div className="row gap-12">
          <label className="strong" htmlFor="live-presenter">
            Presenter:
          </label>
          <select
            id="live-presenter"
            value={presenter?.id ?? ''}
            onChange={(event) => settings.update({ selectedPresenterID: event.target.value })}
          >
            {settings.presenters.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="row wrap gap-12">
          <button type="button" className="btn primary" disabled={!presenter} onClick={presenterID.show}>
            SHOW PRESENTER ID
          </button>
          <button type="button" className="btn" onClick={presenterID.hide}>
            HIDE PRESENTER ID
          </button>
          <Toggle
            label="AUTO PRESENTER ID"
            checked={settings.autoPresenterID}
            onChange={(autoPresenterID) => settings.update({ autoPresenterID })}
          />
        </div>
      </Panel>

      {output.currentGraphic === 'radar' && (
        <Panel className="stack-12">
          <h3>RADAR PLAYBACK</h3>
          <div className="row wrap gap-12">
            <button type="button" className="btn primary" onClick={player.isPlaying ? player.pause : player.play}>
              {player.isPlaying ? 'PAUSE' : 'PLAY'}
            </button>
            <button type="button" className="btn" onClick={player.restart}>
              RESTART LOOP
            </button>
            <button type="button" className="btn" onClick={player.jumpToLatest}>
              LATEST FRAME
            </button>
          </div>
          <div className="row gap-12">
            <span className="secondary">Speed</span>
            <Segmented
              ariaLabel="Speed"
              value={player.speed}
              options={PLAYBACK_SPEEDS}
              labels={DISPLAY_NAMES.speed}
              onChange={player.setSpeed}
            />
          </div>
          {radar.isBuildingLoop && <div className="caption secondary">Building radar loop…</div>}
          {newestFrame != null && (
            <div className="caption secondary">Newest timestamped frame: {formatShortTime(newestFrame)}</div>
          )}
          {radar.loop?.latestMosaic && (
            <div className="caption secondary">
              Latest mosaic fetched: {formatShortTime(radar.loop.latestMosaic.fetchedAt)}
            </div>
          )}
          {radar.loop && isLoopOutdated(radar.loop) && (
            <div className="caption strong warn row gap-8">
              <TriangleAlert size={14} /> RADAR DATA MAY BE OUTDATED
            </div>
          )}
        </Panel>
      )}

      <div className="row gap-16">
        <button type="button" className="btn big grow" onClick={() => take(rundownTarget(-1))}>
          <ChevronLeft size={20} /> BACK
        </button>
        <button type="button" className="btn primary big grow" onClick={() => take(rundownTarget(1))}>
          NEXT <ChevronRight size={20} />
        </button>
      </div>

      {/* Operator-only diagnostics for the clicker/keyboard input path; never shown on Broadcast Output. */}
      <div className="row wrap gap-16 caption">
        {isAppActive ? (
          <span className="strong ok row gap-8">
            <Keyboard size={14} /> CLICKER / KEYBOARD CONTROL ACTIVE
          </span>
        ) : (
          <span className="strong warn row gap-8">
            <TriangleAlert size={14} /> CLICKER CONTROL INACTIVE — CAMPUS WEATHER IS NOT FOCUSED
          </span>
        )}
        {lastControlKey && <span className="secondary">Last control: {lastControlKey}</span>}
      </div>

      <Panel className="stack-12">
        <h3>LIVE RUNDOWN</h3>
        <div className="rundown-list">
          {settings.rundownOrder.map((graphic, index) => (
            <div key={graphic} className="rundown-row">
              <Toggle
                label={LIVE_GRAPHIC_NAMES[graphic]}
                checked={settings.rundownEnabled.includes(graphic)}
                onChange={(enabled) => settings.setRundownEnabled(graphic, enabled)}
              />
              <span className="grow" />
              <button
                type="button"
                className="btn icon"
                aria-label={`Move ${LIVE_GRAPHIC_NAMES[graphic]} earlier`}
                disabled={index === 0}
                onClick={() => settings.moveRundownItem(graphic, -1)}
              >
                <ChevronUp size={16} />
              </button>
              <button
                type="button"
                className="btn icon"
                aria-label={`Move ${LIVE_GRAPHIC_NAMES[graphic]} later`}
                disabled={index === settings.rundownOrder.length - 1}
                onClick={() => settings.moveRundownItem(graphic, 1)}
              >
                <ChevronDown size={16} />
              </button>
            </div>
          ))}
        </div>
        <div className="row wrap gap-12">
          {RUNDOWN_PRESETS.map((preset) => (
            <button key={preset.id} type="button" className="btn" onClick={() => settings.applyRundownPreset(preset.id)}>
              {preset.displayName}
            </button>
          ))}
        </div>
      </Panel>

      <Panel className="stack-12">
        <h3>BROADCAST OUTPUT</h3>
        <div className="row gap-8 strong">
          <span className={`dot ${isOutputOpen ? 'ok-bg' : 'muted-bg'}`} />
          {isOutputOpen ? 'OUTPUT ACTIVE' : 'OUTPUT CLOSED'}
        </div>
        {isBroadcastDisplayUnavailable && <div className="caption warn">Selected broadcast display is unavailable.</div>}
        <div className="row wrap gap-12">
          <button type="button" className="btn primary" onClick={openOutputWindow}>
            {isOutputOpen ? 'SHOW BROADCAST OUTPUT' : 'OPEN BROADCAST OUTPUT'}
          </button>
          {output.isFullscreen ? (
            <button type="button" className="btn" onClick={() => void window.csw.output.exitFullscreen()}>
              EXIT BROADCAST FULLSCREEN
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={!isOutputOpen}
              onClick={() => void window.csw.output.enterFullscreen(settings.broadcastDisplayID)}
            >
              GO FULLSCREEN
            </button>
          )}
        </div>
      </Panel>

      <div>
        <button type="button" className="btn" onClick={() => take('testPattern')}>
          OUTPUT TEST PATTERN
        </button>
      </div>

      {showAlertPreview && previewAlert && (
        <Modal onClose={() => setShowAlertPreview(false)}>
          <div className="stack-16" style={{ width: 640 }}>
            <GraphicPreview>
              <AlertGraphic alert={previewAlert} settings={graphicSettings(settings)} />
            </GraphicPreview>
            <div className="row center">
              <button type="button" className="btn" onClick={() => setShowAlertPreview(false)}>
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
