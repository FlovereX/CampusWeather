// App-level models shared by the main process, the renderer, and the export renderer.
// Everything here is plain JSON so it can cross IPC and be persisted as-is.
// All timestamps are epoch milliseconds.

export type PresenterSafeArea = 'left' | 'right' | 'none'
export type StandbyOutputStyle = 'branded' | 'black'
export type GraphicTransitionStyle = 'cut' | 'dissolve' | 'fadeThroughBlack'
export type TransitionDuration = 'fast' | 'normal' | 'slow'
export type PresenterPosition = 'left' | 'right'
export type RadarCoverage = 'local' | 'regional' | 'wide'
export type PlaybackSpeed = 'slow' | 'normal' | 'fast'

export const SAFE_AREAS: PresenterSafeArea[] = ['left', 'right', 'none']
export const STANDBY_STYLES: StandbyOutputStyle[] = ['branded', 'black']
export const TRANSITION_STYLES: GraphicTransitionStyle[] = ['cut', 'dissolve', 'fadeThroughBlack']
export const TRANSITION_DURATIONS: TransitionDuration[] = ['fast', 'normal', 'slow']
export const PRESENTER_POSITIONS: PresenterPosition[] = ['left', 'right']
export const RADAR_COVERAGES: RadarCoverage[] = ['local', 'regional', 'wide']
export const PLAYBACK_SPEEDS: PlaybackSpeed[] = ['slow', 'normal', 'fast']

export const DISPLAY_NAMES = {
  safeArea: { left: 'Left', right: 'Right', none: 'None' } satisfies Record<PresenterSafeArea, string>,
  standby: { branded: 'Branded', black: 'Black' } satisfies Record<StandbyOutputStyle, string>,
  transition: {
    cut: 'Cut',
    dissolve: 'Dissolve',
    fadeThroughBlack: 'Fade Through Black'
  } satisfies Record<GraphicTransitionStyle, string>,
  duration: { fast: 'Fast', normal: 'Normal', slow: 'Slow' } satisfies Record<TransitionDuration, string>,
  position: { left: 'Left', right: 'Right' } satisfies Record<PresenterPosition, string>,
  coverage: { local: 'Local', regional: 'Regional', wide: 'Wide' } satisfies Record<RadarCoverage, string>,
  speed: { slow: 'Slow', normal: 'Normal', fast: 'Fast' } satisfies Record<PlaybackSpeed, string>
}

export const TRANSITION_SECONDS: Record<TransitionDuration, number> = { fast: 0.2, normal: 0.35, slow: 0.6 }

/** Approximate full width of the requested radar coverage area, in miles. */
export const COVERAGE_SPAN_MILES: Record<RadarCoverage, number> = { local: 100, regional: 250, wide: 450 }

export const FRAME_INTERVAL_MS: Record<PlaybackSpeed, number> = { slow: 900, normal: 650, fast: 400 }

// MARK: - Live graphics

/**
 * A single graphic the Broadcast Output window can show. Standby, Alert, and the
 * diagnostic test pattern are intentionally outside the normal weather rundown.
 */
export type LiveGraphic = 'standby' | 'current' | 'today' | 'hourly' | 'radar' | 'sevenDay' | 'alert' | 'testPattern'

export const LIVE_GRAPHIC_NAMES: Record<LiveGraphic, string> = {
  standby: 'STANDBY',
  current: 'CURRENT',
  today: 'TODAY',
  hourly: 'HOURLY',
  radar: 'RADAR',
  sevenDay: '7-DAY',
  alert: 'ALERT',
  testPattern: 'TEST PATTERN'
}

/** Default weather rundown order/membership; Standby and the test pattern are excluded on purpose. */
export const DEFAULT_RUNDOWN_ORDER: LiveGraphic[] = ['current', 'today', 'hourly', 'radar', 'sevenDay', 'alert']

export type RundownPreset = 'fullWeather' | 'quickWeather' | 'forecastOnly'

export const RUNDOWN_PRESETS: { id: RundownPreset; displayName: string; enabled: LiveGraphic[] }[] = [
  { id: 'fullWeather', displayName: 'FULL WEATHER', enabled: ['current', 'today', 'hourly', 'radar', 'sevenDay', 'alert'] },
  { id: 'quickWeather', displayName: 'QUICK WEATHER', enabled: ['current', 'radar', 'sevenDay'] },
  { id: 'forecastOnly', displayName: 'FORECAST ONLY', enabled: ['today', 'hourly', 'sevenDay'] }
]

// MARK: - Presenters

/**
 * A student who can be assigned to deliver weather on air. Only identity/title text is stored
 * here — the on-camera video comes from the studio switcher, never this app.
 */
export interface Presenter {
  id: string
  name: string
  title: string
}

// MARK: - Overridable values

/**
 * A value normally populated from the NWS API that weather staff can manually
 * override before a graphic is exported or taken to air.
 */
export interface OverridableValue {
  automatic: string
  manualOverride: string | null
}

// MARK: - Weather display models

export interface CurrentConditionsData {
  temperature: OverridableValue
  condition: OverridableValue
  feelsLike: OverridableValue
  wind: OverridableValue
  humidity: OverridableValue
  chanceOfRain: OverridableValue
  iconURL: string | null
}

export interface TodayForecastData {
  high: OverridableValue
  low: OverridableValue
  condition: OverridableValue
  precipChance: OverridableValue
  wind: OverridableValue
  summary: OverridableValue
  iconURL: string | null
  /**
   * True once today's daytime period has ended: the forecast then describes tonight, and
   * `high` is tomorrow's high.
   */
  isNight: boolean
}

export interface HourlyForecastItem {
  id: number
  time: string
  temperature: string
  precipChance: string
  shortForecast: string
  iconURL: string | null
}

export interface DayForecastItem {
  id: number
  dayName: string
  high: OverridableValue
  low: OverridableValue
  shortDescription: OverridableValue
  iconURL: string | null
}

/** Whether the configured location falls inside an alert's area, when that can be determined. */
export type AlertRelevance = 'affectsLocation' | 'nearby' | 'unknown'

/** The broadcast-ready fields shown on the alert graphic; each is independently overridable. */
export interface AlertBroadcastContent {
  title: OverridableValue
  untilText: OverridableValue
  whatToExpect: OverridableValue
  whatToDo: OverridableValue
  affectedAreas: OverridableValue
}

export interface WeatherAlert {
  id: string
  /** Raw NWS event type (e.g. "Heat Advisory"); used for badges/filenames, never overridden. */
  event: string
  /** Raw NWS severity value, preserved exactly (Extreme/Severe/Moderate/Minor/Unknown). */
  severity: string
  rawAreaDesc: string
  rawDescription: string
  rawInstruction: string
  relevance: AlertRelevance
  content: AlertBroadcastContent
}

export type LoadStatus =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'updated' }
  | { kind: 'error'; message: string }

// MARK: - Radar

export interface PixelSize {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

/** A geographic rectangle in WGS84 degrees. */
export interface GeoBoundingBox {
  west: number
  south: number
  east: number
  north: number
}

/** A rectangle in Web Mercator (EPSG:3857) meters. */
export interface MercatorBoundingBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export type RadarFreshness = 'current' | 'recent' | 'outdated' | 'unknown'

export const RADAR_FRESHNESS_LABELS: Record<RadarFreshness, string> = {
  current: 'CURRENT',
  recent: 'RECENT',
  outdated: 'RADAR MAY BE OUTDATED',
  unknown: 'Radar time unavailable'
}

/**
 * Everything needed to redraw a previously-fetched radar composite without hitting the
 * network again; also the unit persisted to the on-disk cache. Images are PNG data URLs.
 */
export interface RadarComposite {
  mapImage: string
  radarImage: string | null
  boundingBox: GeoBoundingBox
  coverage: RadarCoverage
  pixelSize: PixelSize
  markerPoint: Point | null
  /**
   * The NOAA radar frame's own data time, when the service reports one. This is what the
   * broadcast graphic must show; never substitute `fetchedAt` for this.
   */
  frameTime: number | null
  /** When this app actually downloaded the composite. */
  fetchedAt: number
}

/** A single historical radar frame; keeps its own real NOAA observation time. */
export interface RadarFrame {
  radarImage: string
  frameTime: number
}

/**
 * The MapServer's newest mosaic image. NOAA provides no reliable per-image observation time
 * for this service, so only the app's own fetch time is tracked — never shown as a radar time.
 */
export interface LatestRadarMosaic {
  radarImage: string
  fetchedAt: number
}

/**
 * A ready-to-play animation loop. All frames share one map snapshot/extent so roads and
 * cities never appear to move between frames — only the radar layer changes per frame.
 */
export interface RadarLoop {
  /** Oldest to newest, real NOAA observation timestamps. */
  frames: RadarFrame[]
  latestMosaic: LatestRadarMosaic | null
  mapImage: string
  boundingBox: GeoBoundingBox
  coverage: RadarCoverage
  pixelSize: PixelSize
  markerPoint: Point | null
  builtAt: number
}

export type PlayableFrame =
  | { kind: 'historical'; frame: RadarFrame }
  | { kind: 'latestMosaic'; mosaic: LatestRadarMosaic }

/** True when the mosaic is an exact repeat of the newest historical frame (identical PNG bytes). */
export function isLatestMosaicDuplicate(loop: RadarLoop): boolean {
  const last = loop.frames[loop.frames.length - 1]
  return !!loop.latestMosaic && !!last && loop.latestMosaic.radarImage === last.radarImage
}

const MOSAIC_REDUNDANT_WITHIN_MS = 10 * 60 * 1000

/**
 * The untimed "latest" image only earns a place after the timestamped frames when those lag
 * behind. If the newest frame is nearly as recent, appending it could step backwards in time.
 */
export function isLatestMosaicRedundant(loop: RadarLoop): boolean {
  const last = loop.frames[loop.frames.length - 1]
  if (!loop.latestMosaic || !last) return false
  return isLatestMosaicDuplicate(loop) || loop.latestMosaic.fetchedAt - last.frameTime < MOSAIC_REDUNDANT_WITHIN_MS
}

/** Historical frames plus the mosaic frame, unless the mosaic adds nothing. */
export function playableCount(loop: RadarLoop): number {
  return loop.frames.length + (loop.latestMosaic && !isLatestMosaicRedundant(loop) ? 1 : 0)
}

export function playableFrame(loop: RadarLoop, index: number): PlayableFrame | null {
  if (index >= 0 && index < loop.frames.length) {
    return { kind: 'historical', frame: loop.frames[index] }
  }
  if (index === loop.frames.length && loop.latestMosaic && !isLatestMosaicRedundant(loop)) {
    return { kind: 'latestMosaic', mosaic: loop.latestMosaic }
  }
  return null
}

// MARK: - Export scenes

/** The subset of settings a broadcast graphic needs to draw itself. */
export interface GraphicSettings {
  schoolDisplayName: string
  locationName: string
  /** Short name for the configured location, shown on the radar marker and alert badge. */
  mapLabel: string
  safeArea: PresenterSafeArea
  standbyOutputStyle: StandbyOutputStyle
  radarShowLocationMarker: boolean
  /** Whether this rendering carries the "Campus Weather by FlovereX" credit. */
  showAttribution: boolean
  /** Font family name used for all text on the graphic. */
  fontFamily: string
  /**
   * When set, the graphic is drawn as opaque panels on this solid colour instead of the normal
   * background, so a switcher can key the panels over a camera shot. Live output only.
   */
  keyColor: string | null
}

export type SceneContent =
  | { kind: 'current'; data: CurrentConditionsData; todayHigh: string; tonightLow: string; isNight: boolean }
  | { kind: 'today'; data: TodayForecastData }
  | { kind: 'hourly'; items: HourlyForecastItem[] }
  | { kind: 'sevenDay'; items: DayForecastItem[] }
  | { kind: 'radar'; composite: RadarComposite; isShowingCachedComposite: boolean }
  | { kind: 'alert'; alert: WeatherAlert }

/** A complete, self-contained description of one exportable 1920x1080 graphic. */
export interface GraphicScene {
  content: SceneContent
  settings: GraphicSettings
  /** NWS icon URL -> image data URL. */
  icons: Record<string, string>
  /** Baked into the export only when the operator has explicitly opted in. */
  presenterOverlay: { presenter: Presenter; position: PresenterPosition } | null
}

export const CANVAS_WIDTH = 1920
export const CANVAS_HEIGHT = 1080
/** Working resolution for both the NOAA image and the base map (16:9, matches the broadcast canvas). */
export const RADAR_PIXEL_SIZE: PixelSize = { width: 1600, height: 900 }

/** Badge text for an alert whose area contains the configured location. */
export function affectsLabel(mapLabel: string): string {
  return `AFFECTS ${(mapLabel.trim() || 'CAMPUS').toUpperCase()}`
}

// MARK: - Graphic look

export const DEFAULT_GRAPHIC_FONT = 'Nunito Variable'

/** Fonts shipped with the app, so they render identically on every computer and in exports. */
export const BUILT_IN_FONTS: { family: string; label: string }[] = [
  { family: 'Nunito Variable', label: 'Nunito (default)' },
  { family: 'Inter Variable', label: 'Inter' },
  { family: 'Montserrat Variable', label: 'Montserrat' },
  { family: 'Source Sans 3 Variable', label: 'Source Sans' },
  { family: 'Oswald Variable', label: 'Oswald (condensed)' },
  { family: 'Roboto Slab Variable', label: 'Roboto Slab (serif)' }
]

/** Reduces a font name to characters that are safe inside a CSS font-family value. */
export function cleanFontName(name: string): string {
  return name.replace(/["'\\;{}<>]/g, '').trim()
}

/** CSS font-family value for a chosen font, falling back to the default if it isn't available. */
export function fontStack(family: string): string {
  return `"${cleanFontName(family) || DEFAULT_GRAPHIC_FONT}", "${DEFAULT_GRAPHIC_FONT}", system-ui, sans-serif`
}

export type ChromaKey = 'off' | 'green' | 'blue' | 'magenta'

export const CHROMA_KEYS: ChromaKey[] = ['off', 'green', 'blue', 'magenta']
export const CHROMA_KEY_NAMES: Record<ChromaKey, string> = { off: 'Off', green: 'Green', blue: 'Blue', magenta: 'Magenta' }
/** Fully saturated colours, which is what a keyer separates most cleanly from a computer source. */
export const CHROMA_KEY_COLORS: Record<ChromaKey, string | null> = {
  off: null,
  green: 'rgb(0, 255, 0)',
  blue: 'rgb(0, 0, 255)',
  magenta: 'rgb(255, 0, 255)'
}

// MARK: - Live radar presentation

/**
 * How the on-air radar should be shown:
 * - `loop`: the timestamped frames are recent, so play the animation.
 * - `latestOnly`: the timestamped frames are stale but a recently fetched latest image exists,
 *   so show just that image rather than animating old weather.
 * - `outdated`: nothing recent is available; show what there is, with a warning.
 */
export type LiveRadarMode = 'loop' | 'latestOnly' | 'outdated'

export function liveRadarMode(loop: RadarLoop, now: number, outdatedAfterMs: number): LiveRadarMode {
  // Only a frame's own observation time says how old the weather is; when the latest image was
  // downloaded says nothing about the frames before it.
  const newestFrame = loop.frames[loop.frames.length - 1]?.frameTime
  if (newestFrame != null && now - newestFrame <= outdatedAfterMs) return 'loop'
  const mosaic = loop.latestMosaic
  const hasFreshMosaic = !!mosaic && now - mosaic.fetchedAt <= outdatedAfterMs && !isLatestMosaicRedundant(loop)
  return hasFreshMosaic ? 'latestOnly' : 'outdated'
}

const LOOP_WINDOW_MS = 60 * 60 * 1000
const LOOP_SLOT_MS = 5 * 60 * 1000
const LOOP_MAX_FRAMES = 14

/**
 * Picks the frames for an animated loop from the available observation times: about one per
 * five minutes across the last hour, plus the newest. Sources that publish every couple of
 * minutes would otherwise fill the loop with only the last few minutes of weather. Each
 * slot keeps its earliest frame, so the choice stays stable as new frames arrive. Falls back
 * to whatever exists if the cadence is sparse; never invents a timestamp.
 */
export function selectLoopFrameTimes(available: number[]): number[] {
  const sorted = [...new Set(available)].sort((a, b) => a - b)
  if (sorted.length === 0) return []
  const newest = sorted[sorted.length - 1]
  const firstInSlot = new Map<number, number>()
  for (const time of sorted) {
    if (time < newest - LOOP_WINDOW_MS) continue
    const slot = Math.floor(time / LOOP_SLOT_MS)
    if (!firstInSlot.has(slot)) firstInSlot.set(slot, time)
  }
  const chosen = [...new Set([...firstInSlot.values(), newest])].sort((a, b) => a - b).slice(-LOOP_MAX_FRAMES)
  return chosen.length >= 2 ? chosen : sorted.slice(-LOOP_MAX_FRAMES)
}
