import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Keyboard, TriangleAlert } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { formatShortTime } from '../../../shared/formatting'
import type { DisplayInfo } from '../../../shared/ipc'
import {
  DISPLAY_NAMES,
  LIVE_GRAPHIC_NAMES,
  PLAYBACK_SPEEDS,
  playableFrame,
  RUNDOWN_PRESETS,
  type LiveGraphic
} from '../../../shared/models'
import { GraphicPreview, Panel, Segmented, Toggle } from '../components/ui'
import { LiveGraphicContent, LivePresenterOverlay } from '../graphics/Live'
import { ensureRadarLoopPolling, openOutputWindow } from '../store/coordination'
import { useLoopPlayer, useOutput, usePresenterID } from '../store/live'
import { radarLoopMode, useRadar } from '../store/radar'
import { rundownTarget, takeGraphic, useLiveControl } from '../store/rundown'
import { selectedPresenter, useSettings } from '../store/settings'
import { useWeather } from '../store/weather'

const GRAPHIC_BUTTONS: LiveGraphic[] = ['standby', 'current', 'today', 'hourly', 'radar', 'sevenDay', 'alert']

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

  const isInputActive = useLiveControl((state) => state.isInputActive)
  const lastControlKey = useLiveControl((state) => state.lastControlKey)
  const take = takeGraphic

  // Going to the Live screen means a show is being set up: start keeping the radar loop current.
  useEffect(ensureRadarLoopPolling, [])

  const presenter = selectedPresenter(settings)
  const nextName = LIVE_GRAPHIC_NAMES[rundownTarget(1)]
  const isOutputOpen = output.outputWindow !== null
  const isBroadcastDisplayUnavailable =
    settings.broadcastDisplayID !== 0 &&
    displays.length > 0 &&
    !displays.some((display) => display.id === settings.broadcastDisplayID)

  let radarFrameText: string | null = null
  const loopMode = radar.loop ? radarLoopMode(radar.loop) : null
  if (radar.loop) {
    const index = loopMode === 'latestOnly' ? radar.loop.frames.length : player.currentFrameIndex
    const frame = playableFrame(radar.loop, index)
    if (frame?.kind === 'historical') radarFrameText = formatShortTime(frame.frame.frameTime)
    if (frame?.kind === 'latestMosaic') radarFrameText = 'LATEST'
  } else if (radar.composite?.frameTime != null) {
    radarFrameText = formatShortTime(radar.composite.frameTime)
  }

  const newestFrame = radar.loop?.frames[radar.loop.frames.length - 1]?.frameTime

  return (
    <div className="stack-24" data-live-screen>
      <header>
        <h1>{settings.schoolDisplayName}</h1>
        <p className="eyebrow">LIVE WEATHER CONTROL</p>
      </header>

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
          {loopMode === 'latestOnly' && (
            <div className="caption strong warn row gap-8">
              <TriangleAlert size={14} /> NOAA'S TIMESTAMPED RADAR IS BEHIND — SHOWING THE LATEST IMAGE ONLY, NOT THE LOOP
            </div>
          )}
          {loopMode === 'outdated' && (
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
        {isInputActive ? (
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

    </div>
  )
}
