import type { ReactNode } from 'react'
import { formatShortTime } from '../../../shared/formatting'
import {
  affectsLabel,
  playableCount,
  playableFrame,
  type CurrentConditionsData,
  type DayForecastItem,
  type GraphicScene,
  type GraphicSettings,
  type HourlyForecastItem,
  type PixelSize,
  type Point,
  type Presenter,
  type PresenterPosition,
  type RadarComposite,
  type RadarLoop,
  type TodayForecastData,
  type WeatherAlert
} from '../../../shared/models'
import { cur } from '../../../shared/overridable'
import { MAP_ATTRIBUTION } from '../store/mapSnapshot'
import {
  BroadcastCanvas,
  contentSize,
  FitText,
  GraphicHeader,
  IconTile,
  lookStyle,
  StatCard,
  WeatherCanvas,
  type GraphicLook
} from './primitives'

type Icons = Record<string, string>

// MARK: - Current conditions

export function CurrentConditionsGraphic({
  data,
  todayHigh,
  tonightLow,
  isNight,
  settings,
  icons
}: {
  data: CurrentConditionsData
  todayHigh: string
  tonightLow: string
  isNight: boolean
  settings: GraphicSettings
  icons: Icons
}): ReactNode {
  return (
    <WeatherCanvas settings={settings} className="g-stack">
      <GraphicHeader brand={settings.schoolDisplayName} subtitle="CURRENT CONDITIONS" />

      <div className="g-hero">
        <IconTile url={data.iconURL} icons={icons} size={200} />
        <div className="g-hero-text" style={{ gap: 4 }}>
          <div className="f-giant" style={{ whiteSpace: 'nowrap' }}>
            {cur(data.temperature)}
          </div>
          <FitText text={cur(data.condition).toUpperCase()} className="f-condition c-dim90" minScale={0.6} />
        </div>
      </div>

      <div className="g-stat-grid">
        <StatCard label="FEELS LIKE" value={cur(data.feelsLike)} />
        <StatCard label="HUMIDITY" value={cur(data.humidity)} />
        <StatCard label="WIND" value={cur(data.wind)} />
        <StatCard label="RAIN CHANCE" value={cur(data.chanceOfRain)} />
        <StatCard label={isNight ? "TOMORROW'S HIGH" : "TODAY'S HIGH"} value={todayHigh} />
        <StatCard label="TONIGHT'S LOW" value={tonightLow} />
      </div>

      <div className="bg-spacer" />
      <FitText text={settings.locationName.toUpperCase()} className="f-footer c-dim55" />
    </WeatherCanvas>
  )
}

// MARK: - Today's forecast

export function TodayForecastGraphic({
  data,
  settings,
  icons
}: {
  data: TodayForecastData
  settings: GraphicSettings
  icons: Icons
}): ReactNode {
  const summary = cur(data.summary)
  return (
    <WeatherCanvas settings={settings} className="g-stack">
      <GraphicHeader brand={settings.schoolDisplayName} subtitle={data.isNight ? "TONIGHT'S FORECAST" : "TODAY'S FORECAST"} />

      <div className="g-hero">
        <IconTile url={data.iconURL} icons={icons} size={200} />
        <div className="g-hero-text" style={{ gap: 10 }}>
          <FitText text={cur(data.condition).toUpperCase()} className="f-condition" minScale={0.6} />
          {summary && <div className="f-body c-dim75 g-summary">{summary}</div>}
        </div>
      </div>

      <div className="g-stat-row">
        <StatCard label={data.isNight ? "TOMORROW'S HIGH" : 'HIGH'} value={cur(data.high)} valueClass="f-large" />
        <StatCard label="TONIGHT'S LOW" value={cur(data.low)} valueClass="f-large" />
      </div>
      <div className="g-stat-row">
        <StatCard label="RAIN CHANCE" value={cur(data.precipChance)} />
        <StatCard label="WIND" value={cur(data.wind)} />
      </div>

      <div className="bg-spacer" />
      <FitText text={settings.locationName.toUpperCase()} className="f-footer c-dim55" />
    </WeatherCanvas>
  )
}

// MARK: - Hourly forecast

export function HourlyForecastGraphic({
  items,
  settings,
  icons
}: {
  items: HourlyForecastItem[]
  settings: GraphicSettings
  icons: Icons
}): ReactNode {
  return (
    <WeatherCanvas settings={settings} className="g-strip-stack">
      <GraphicHeader brand={settings.schoolDisplayName} subtitle="HOURLY FORECAST" />
      <div className="bg-spacer" />
      <div className="g-strip" style={{ gap: 20 }}>
        {items.slice(0, 8).map((item) => (
          <div key={item.id} className="g-strip-card g-hour-card bg-card">
            <div className="f-label c-dim80">{item.time}</div>
            <IconTile url={item.iconURL} icons={icons} size={108} />
            <FitText text={item.temperature} className="f-large w-semibold" minScale={0.7} />
            <div className="f-caption c-blue">{item.precipChance}</div>
          </div>
        ))}
      </div>
      <div className="bg-spacer" />
    </WeatherCanvas>
  )
}

// MARK: - 7-day forecast

export function SevenDayForecastGraphic({
  items,
  settings,
  icons
}: {
  items: DayForecastItem[]
  settings: GraphicSettings
  icons: Icons
}): ReactNode {
  return (
    <WeatherCanvas settings={settings} className="g-strip-stack">
      <GraphicHeader brand={settings.schoolDisplayName} subtitle="7-DAY FORECAST" />
      <div className="bg-spacer" />
      <div className="g-strip" style={{ gap: 18 }}>
        {items.slice(0, 7).map((item) => (
          <div key={item.id} className="g-strip-card g-day-card bg-card">
            <FitText text={item.dayName} className="f-label w-bold" />
            <IconTile url={item.iconURL} icons={icons} size={86} />
            <FitText text={cur(item.high)} className="f-body w-bold" minScale={0.7} />
            <FitText text={cur(item.low)} className="f-body c-dim60" minScale={0.7} />
            <FitText text={cur(item.shortDescription)} className="f-caption c-blue" minScale={0.6} />
          </div>
        ))}
      </div>
      <div className="bg-spacer" />
    </WeatherCanvas>
  )
}

// MARK: - Radar

function WarningIcon(): ReactNode {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.5 2.5 20h19L12 3.5Z" />
      <path d="M12 10v4.5M12 17.2v.3" />
    </svg>
  )
}

function ReflectivityLegend(): ReactNode {
  return (
    <div className="g-legend bg-card">
      <div className="f-caption c-dim80">REFLECTIVITY</div>
      <div className="bar" />
      <div className="ends f-caption c-dim60">
        <span>LIGHT</span>
        <span>HEAVY</span>
      </div>
    </div>
  )
}

/**
 * Shared radar layout: one base map, any number of stacked radar layers (only the active one
 * visible, so a playing loop never re-decodes images or flickers), marker, legend, attribution.
 */
function RadarLayout({
  settings,
  mapImage,
  radarLayers,
  activeLayer,
  pixelSize,
  markerPoint,
  timestampLine,
  statusLine
}: {
  settings: GraphicSettings
  mapImage: string | null
  radarLayers: string[]
  activeLayer: number
  pixelSize: PixelSize
  markerPoint: Point | null
  timestampLine: string
  statusLine: ReactNode
}): ReactNode {
  // Fill the content area with the 16:9 map without stretching; map and radar are cropped
  // identically, so they stay aligned.
  const area = contentSize(settings.safeArea)
  const scale = Math.max(area.width / pixelSize.width, area.height / pixelSize.height)
  const fit = { width: pixelSize.width * scale, height: pixelSize.height * scale }
  const marker =
    settings.radarShowLocationMarker && markerPoint
      ? { x: markerPoint.x * scale, y: markerPoint.y * scale }
      : null

  return (
    <WeatherCanvas settings={settings}>
      <div className="g-radar-map">
        {mapImage ? (
          <div className="g-radar-fit" style={fit}>
            <img className="base-map" src={mapImage} alt="" draggable={false} />
            {radarLayers.map((image, index) => (
              <img
                key={index}
                className="radar-layer"
                src={image}
                alt=""
                draggable={false}
                style={{ visibility: index === activeLayer ? 'visible' : 'hidden' }}
              />
            ))}
            {marker && <div className="g-marker" style={{ left: marker.x, top: marker.y }} />}
            {marker && settings.mapLabel.trim() && (
              <div className="g-marker-label f-caption w-bold" style={{ left: marker.x, top: marker.y + 28 }}>
                {settings.mapLabel.trim().toUpperCase()}
              </div>
            )}
          </div>
        ) : (
          <div className="g-radar-unavailable">
            <WarningIcon />
            <div className="f-condition">Radar Unavailable</div>
          </div>
        )}
      </div>

      <div className="g-radar-scrim" />
      <div className="g-radar-scrim bottom" />

      <div className="g-radar-overlay">
        <GraphicHeader brand={settings.schoolDisplayName} subtitle="CURRENT RADAR" />
        <div className="bg-spacer" />
        <div className="g-radar-footer">
          <div className="lines">
            <div className="f-footer">{timestampLine}</div>
            {statusLine}
            <div className="f-caption c-dim75">Radar: NOAA / National Weather Service</div>
            {mapImage && <div className="f-caption c-dim75">{MAP_ATTRIBUTION}</div>}
          </div>
          <ReflectivityLegend />
        </div>
      </div>
    </WeatherCanvas>
  )
}

const TIME_UNAVAILABLE = 'RADAR • Radar time unavailable'

export function RadarGraphic({
  composite,
  isShowingCachedComposite,
  settings
}: {
  composite: RadarComposite | null
  isShowingCachedComposite: boolean
  settings: GraphicSettings
}): ReactNode {
  return (
    <RadarLayout
      settings={settings}
      mapImage={composite?.mapImage ?? null}
      radarLayers={composite?.radarImage ? [composite.radarImage] : []}
      activeLayer={0}
      pixelSize={composite?.pixelSize ?? { width: 16, height: 9 }}
      markerPoint={composite?.markerPoint ?? null}
      timestampLine={composite?.frameTime != null ? `RADAR • ${formatShortTime(composite.frameTime)}` : TIME_UNAVAILABLE}
      statusLine={isShowingCachedComposite && <div className="f-caption c-dim70">Showing cached radar</div>}
    />
  )
}

/**
 * Live-mode animated counterpart to `RadarGraphic`: identical branding, legend, marker, and
 * attribution, but the radar layer plays back recent NOAA frames over one unchanging base map.
 */
export function AnimatedRadarGraphic({
  loop,
  currentFrameIndex,
  isDataOutdated,
  settings
}: {
  loop: RadarLoop
  currentFrameIndex: number
  isDataOutdated: boolean
  settings: GraphicSettings
}): ReactNode {
  const count = playableCount(loop)
  const activeIndex = playableFrame(loop, currentFrameIndex) ? currentFrameIndex : Math.max(0, count - 1)
  const active = playableFrame(loop, activeIndex)

  const layers = loop.frames.map((frame) => frame.radarImage)
  if (count > loop.frames.length && loop.latestMosaic) layers.push(loop.latestMosaic.radarImage)

  let timestampLine = TIME_UNAVAILABLE
  if (active?.kind === 'historical') timestampLine = `RADAR • ${formatShortTime(active.frame.frameTime)}`
  if (active?.kind === 'latestMosaic') timestampLine = 'LATEST RADAR'

  return (
    <RadarLayout
      settings={settings}
      mapImage={loop.mapImage}
      radarLayers={layers}
      activeLayer={activeIndex}
      pixelSize={loop.pixelSize}
      markerPoint={loop.markerPoint}
      timestampLine={timestampLine}
      statusLine={isDataOutdated && <div className="f-caption c-orange">RADAR DATA MAY BE OUTDATED</div>}
    />
  )
}

// MARK: - Alert

function AlertPanel({ label, value, valueClass = 'f-panel' }: { label: string; value: string; valueClass?: string }): ReactNode {
  return (
    <div className="g-alert-panel bg-card">
      <div className="f-label w-bold c-blue label">{label}</div>
      <FitText text={value || 'Not specified'} className={valueClass} minScale={0.75} lines={4} />
    </div>
  )
}

export function AlertGraphic({ alert, settings }: { alert: WeatherAlert; settings: GraphicSettings }): ReactNode {
  // NWS's official severity values are preserved as-is; only the color mapping is our own.
  const severityClass = ['extreme', 'severe', 'moderate', 'minor'].find((s) => s === alert.severity.toLowerCase()) ?? ''
  return (
    <WeatherCanvas settings={settings} className="g-alert-stack">
      <GraphicHeader brand={settings.schoolDisplayName} subtitle="WEATHER ALERT" />

      <div className="g-alert-top">
        <FitText text={cur(alert.content.title).toUpperCase()} className="f-condition title" minScale={0.65} lines={2} />
        <div className="g-alert-badges">
          <div className={`g-badge g-severity f-label w-bold ${severityClass}`}>{alert.severity.toUpperCase()}</div>
          {alert.relevance !== 'unknown' && (
            <div className={`g-badge g-relevance f-caption w-bold ${alert.relevance === 'affectsLocation' ? 'affects' : ''}`}>
              {alert.relevance === 'affectsLocation' ? affectsLabel(settings.mapLabel) : 'NEARBY ALERT'}
            </div>
          )}
        </div>
      </div>

      <div className="g-alert-grid">
        <AlertPanel label="UNTIL" value={cur(alert.content.untilText)} valueClass="f-until" />
        <AlertPanel label="WHAT TO EXPECT" value={cur(alert.content.whatToExpect)} />
        <AlertPanel label="WHAT TO DO" value={cur(alert.content.whatToDo)} />
        <AlertPanel label="AFFECTED AREAS" value={cur(alert.content.affectedAreas)} />
      </div>

      <div className="bg-spacer" />
      <div className="f-footer c-dim60">Source: National Weather Service</div>
    </WeatherCanvas>
  )
}

// MARK: - Standby / test pattern / presenter

/** Shown on the Broadcast Output when nothing is on air. No weather data is ever displayed here. */
export function StandbyGraphic({ settings }: { settings: GraphicSettings }): ReactNode {
  if (settings.standbyOutputStyle === 'black') {
    return <div className="bg-canvas is-black" />
  }
  // With keyed output, standby means nothing is keyed over the camera at all.
  if (settings.keyColor) {
    return <div className="bg-canvas" style={{ background: settings.keyColor }} />
  }
  return (
    <BroadcastCanvas safeArea="none" className="g-standby" look={settings}>
      <div className="f-brand">{settings.schoolDisplayName}</div>
      <div className="f-subtitle c-accent sub">WEATHER</div>
    </BroadcastCanvas>
  )
}

/**
 * Diagnostic 1920x1080 pattern for verifying the computer -> switcher signal path.
 * Deliberately separate from the normal weather rundown.
 */
export function TestPatternGraphic(): ReactNode {
  return (
    <div className="bg-canvas is-black">
      <div className="g-test-box" style={{ inset: 192, borderColor: 'rgb(255, 59, 48)' }} />
      <div className="g-test-box" style={{ inset: 96, borderColor: 'rgb(255, 204, 0)' }} />
      <div className="g-test-line" style={{ left: 959, top: 0, width: 2, height: 1080 }} />
      <div className="g-test-line" style={{ left: 0, top: 539, width: 1920, height: 2 }} />
      <div className="g-test-text">
        <div style={{ fontSize: 44, fontWeight: 700 }}>CAMPUS WEATHER OUTPUT TEST</div>
        <div className="c-accent" style={{ fontSize: 64, fontWeight: 800 }}>
          1920×1080
        </div>
      </div>
    </div>
  )
}

/**
 * Presenter identification lower-third. The studio switcher keys the presenter's camera over
 * this graphic — this only ever renders the name/title card. Drawn on top of, and independent
 * from, the main graphic.
 */
export function PresenterLowerThird({
  presenter,
  position,
  look,
  progress = 1
}: {
  look: GraphicLook
  presenter: Presenter
  position: PresenterPosition
  /** 0 = fully hidden, 1 = fully shown. Static exports always use 1. */
  progress?: number
}): ReactNode {
  return (
    <div
      className={`g-lower-third ${position} ${look.keyColor ? 'chroma' : ''}`}
      style={{ ...lookStyle(look), opacity: progress, transform: `translateY(${(1 - progress) * 28}px)` }}
    >
      <div className="card">
        <div className="f-subtitle w-heavy">{presenter.name.toUpperCase()}</div>
        <div className="f-caption w-bold c-accent title">{presenter.title.toUpperCase()}</div>
      </div>
    </div>
  )
}

// MARK: - Scene (export)

/** Draws one self-contained export scene, including the presenter ID when it was opted in. */
export function SceneView({ scene }: { scene: GraphicScene }): ReactNode {
  const { content, settings, icons } = scene
  let graphic: ReactNode
  switch (content.kind) {
    case 'current':
      graphic = (
        <CurrentConditionsGraphic
          data={content.data}
          todayHigh={content.todayHigh}
          tonightLow={content.tonightLow}
          isNight={content.isNight}
          settings={settings}
          icons={icons}
        />
      )
      break
    case 'today':
      graphic = <TodayForecastGraphic data={content.data} settings={settings} icons={icons} />
      break
    case 'hourly':
      graphic = <HourlyForecastGraphic items={content.items} settings={settings} icons={icons} />
      break
    case 'sevenDay':
      graphic = <SevenDayForecastGraphic items={content.items} settings={settings} icons={icons} />
      break
    case 'radar':
      graphic = (
        <RadarGraphic
          composite={content.composite}
          isShowingCachedComposite={content.isShowingCachedComposite}
          settings={settings}
        />
      )
      break
    case 'alert':
      graphic = <AlertGraphic alert={content.alert} settings={settings} />
      break
  }
  return (
    <div style={{ position: 'relative', width: 1920, height: 1080 }}>
      {graphic}
      {scene.presenterOverlay && (
        <PresenterLowerThird
          presenter={scene.presenterOverlay.presenter}
          position={scene.presenterOverlay.position}
          look={settings}
        />
      )}
    </div>
  )
}
