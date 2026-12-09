import type { ReactNode } from 'react'
import { CHROMA_KEY_COLORS, type LiveGraphic, type WeatherAlert } from '../../../shared/models'
import { cur } from '../../../shared/overridable'
import { useLoopPlayer, useOutput, usePresenterID } from '../store/live'
import { radarLoopMode, useRadar } from '../store/radar'
import { graphicSettings, selectedPresenter, useSettings } from '../store/settings'
import { useWeather } from '../store/weather'
import {
  AlertGraphic,
  AnimatedRadarGraphic,
  CurrentConditionsGraphic,
  HourlyForecastGraphic,
  PresenterLowerThird,
  RadarGraphic,
  SevenDayForecastGraphic,
  StandbyGraphic,
  TestPatternGraphic,
  TodayForecastGraphic
} from './Graphics'
import { ScaledCanvas } from './primitives'

function LiveRadar(): ReactNode {
  const settings = graphicSettings(useSettings(), 'live')
  const loop = useRadar((state) => state.loop)
  const composite = useRadar((state) => state.composite)
  const isShowingCachedComposite = useRadar((state) => state.isShowingCachedComposite)
  const currentFrameIndex = useLoopPlayer((state) => state.currentFrameIndex)

  if (loop && loop.frames.length >= 2) {
    const mode = radarLoopMode(loop)
    return (
      <AnimatedRadarGraphic
        loop={loop}
        // The latest image sits one past the last timestamped frame.
        currentFrameIndex={mode === 'latestOnly' ? loop.frames.length : currentFrameIndex}
        isDataOutdated={mode === 'outdated'}
        settings={settings}
      />
    )
  }
  return <RadarGraphic composite={composite} isShowingCachedComposite={isShowingCachedComposite} settings={settings} />
}

/**
 * Renders whichever graphic is "on air", from live app state. Shared by the Broadcast Output
 * window and the operator's ON AIR preview so both always show exactly the same thing.
 */
export function LiveGraphicContent({
  graphic,
  onAirAlert
}: {
  graphic: LiveGraphic
  onAirAlert: WeatherAlert | null
}): ReactNode {
  const settings = graphicSettings(useSettings(), 'live')
  const weather = useWeather()

  switch (graphic) {
    case 'standby':
      return <StandbyGraphic settings={settings} />
    case 'current':
      return (
        <CurrentConditionsGraphic
          data={weather.current}
          todayHigh={cur(weather.today.high)}
          tonightLow={cur(weather.today.low)}
          isNight={weather.today.isNight}
          settings={settings}
          icons={weather.icons}
        />
      )
    case 'today':
      return <TodayForecastGraphic data={weather.today} settings={settings} icons={weather.icons} />
    case 'hourly':
      return <HourlyForecastGraphic items={weather.hourly} settings={settings} icons={weather.icons} />
    case 'radar':
      return <LiveRadar />
    case 'sevenDay':
      return <SevenDayForecastGraphic items={weather.sevenDay} settings={settings} icons={weather.icons} />
    case 'alert':
      return onAirAlert ? <AlertGraphic alert={onAirAlert} settings={settings} /> : <StandbyGraphic settings={settings} />
    case 'testPattern':
      return <TestPatternGraphic />
  }
}

/** The presenter ID lower-third, while it is mounted; drawn independently of graphic transitions. */
export function LivePresenterOverlay(): ReactNode {
  const isMounted = usePresenterID((state) => state.isMounted)
  const progress = usePresenterID((state) => state.progress)
  const settings = useSettings()
  const presenter = selectedPresenter(settings)
  if (!isMounted || !presenter) return null
  return (
    <PresenterLowerThird
      presenter={presenter}
      position={settings.presenterPosition}
      look={graphicSettings(settings, 'live')}
      progress={progress}
    />
  )
}

/**
 * The entire contents of the Broadcast Output window: only the clean 16:9 graphic, scaled to
 * fill without stretching. No buttons, status, or editor chrome ever appear here.
 */
export function BroadcastOutputView(): ReactNode {
  const output = useOutput()
  // With keyed output, "fade through black" fades through the key colour: graphics off, then on.
  const keyColor = CHROMA_KEY_COLORS[useSettings((state) => state.chromaKey)]
  const transition = output.fadeSeconds > 0 ? `opacity ${output.fadeSeconds}s ease-in-out` : 'none'

  return (
    <div className={`output-root ${output.isFullscreen || output.isFillingDisplay ? 'is-fullscreen' : ''}`}>
      <ScaledCanvas mode="contain">
        {output.outgoingGraphic && (
          <div key="outgoing" className="output-layer" style={{ opacity: output.outgoingOpacity, transition }}>
            <LiveGraphicContent graphic={output.outgoingGraphic} onAirAlert={output.onAirAlert} />
          </div>
        )}
        <div key="incoming" className="output-layer" style={{ opacity: output.incomingOpacity, transition }}>
          <LiveGraphicContent graphic={output.incomingGraphic} onAirAlert={output.onAirAlert} />
        </div>
        <div
          key="black"
          className="output-layer output-black"
          style={{ opacity: output.blackOverlayOpacity, transition, background: keyColor ?? undefined }}
        />
        <LivePresenterOverlay />
      </ScaledCanvas>
    </div>
  )
}
