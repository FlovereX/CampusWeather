// Raw api.weather.gov response shapes (only the fields this app reads) and the pure
// functions that turn them into broadcast display models.

import { broadcastAreas, broadcastUntilLabel, parseAlert, whatToDo, whatToExpect } from './alertFormatter'
import { broadcastLabel } from './conditionNormalizer'
import { celsiusToFahrenheit, compassDirection, hourLabel, kmhToMph, weekdayLabel } from './formatting'
import type {
  AlertBroadcastContent,
  AlertRelevance,
  CurrentConditionsData,
  DayForecastItem,
  HourlyForecastItem,
  OverridableValue,
  TodayForecastData,
  WeatherAlert
} from './models'
import { ov, updatingAutomatic } from './overridable'

interface NWSValue {
  value: number | null
}

export interface NWSPointsResponse {
  properties: {
    forecast: string
    forecastHourly: string
    observationStations: string
  }
}

export interface NWSForecastPeriod {
  number: number
  name: string
  startTime: string
  isDaytime: boolean
  temperature: number
  probabilityOfPrecipitation?: NWSValue | null
  windSpeed: string
  windDirection: string
  icon: string
  shortForecast: string
  detailedForecast: string
}

export interface NWSForecastResponse {
  properties: { periods: NWSForecastPeriod[] }
}

export interface NWSObservationResponse {
  properties: {
    textDescription?: string | null
    temperature: NWSValue
    windSpeed?: NWSValue | null
    windDirection?: NWSValue | null
    relativeHumidity?: NWSValue | null
    heatIndex?: NWSValue | null
    windChill?: NWSValue | null
    icon?: string | null
  }
}

export interface NWSGeometry {
  type: string
  coordinates?: unknown
}

export interface NWSAlertFeature {
  id: string
  /** GeoJSON geometry for the alert area; null for products that rely on zone/county codes instead. */
  geometry: NWSGeometry | null
  properties: {
    event: string
    severity: string
    areaDesc: string
    description?: string | null
    instruction?: string | null
    ends?: string | null
    expires?: string | null
  }
}

export interface NWSAlertsResponse {
  features: NWSAlertFeature[]
}

// MARK: - Geometry

type Ring = number[][]

/** Ray-casting test against a ring of GeoJSON `[longitude, latitude]` pairs. */
function isPointInRing(x: number, y: number, ring: Ring): boolean {
  if (ring.length < 3) return false
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Only the outer ring is tested; holes are ignored — good enough for alert relevance. */
function isPointInPolygon(latitude: number, longitude: number, rings: Ring[]): boolean {
  return rings.length > 0 && isPointInRing(longitude, latitude, rings[0])
}

export function geometryContains(geometry: NWSGeometry, latitude: number, longitude: number): boolean {
  if (!Array.isArray(geometry.coordinates)) return false
  if (geometry.type === 'Polygon') {
    return isPointInPolygon(latitude, longitude, geometry.coordinates as Ring[])
  }
  if (geometry.type === 'MultiPolygon') {
    return (geometry.coordinates as Ring[][]).some((rings) => isPointInPolygon(latitude, longitude, rings))
  }
  return false
}

// MARK: - Placeholders

export const PLACEHOLDER_CURRENT: CurrentConditionsData = {
  temperature: ov('N/A'),
  condition: ov('Awaiting data'),
  feelsLike: ov('N/A'),
  wind: ov('N/A'),
  humidity: ov('N/A'),
  chanceOfRain: ov('N/A'),
  iconURL: null
}

export const PLACEHOLDER_TODAY: TodayForecastData = {
  high: ov('N/A'),
  low: ov('N/A'),
  condition: ov('Awaiting data'),
  precipChance: ov('N/A'),
  wind: ov('N/A'),
  summary: ov(''),
  iconURL: null,
  isNight: false
}

// MARK: - Building display models from raw NWS responses

function percent(value: NWSValue | null | undefined): string | null {
  return value?.value == null ? null : `${value.value}%`
}

export function buildCurrentConditions(
  observation: NWSObservationResponse | null,
  periods: NWSForecastPeriod[]
): CurrentConditionsData {
  const obs = observation?.properties
  const firstPeriod = periods[0] as NWSForecastPeriod | undefined

  let temperature = 'N/A'
  if (obs?.temperature?.value != null) {
    temperature = `${celsiusToFahrenheit(obs.temperature.value)}°`
  } else if (firstPeriod) {
    temperature = `${firstPeriod.temperature}°`
  }

  let feelsLike = temperature
  if (obs?.heatIndex?.value != null) {
    feelsLike = `${celsiusToFahrenheit(obs.heatIndex.value)}°`
  } else if (obs?.windChill?.value != null) {
    feelsLike = `${celsiusToFahrenheit(obs.windChill.value)}°`
  }

  let wind = 'N/A'
  if (obs?.windSpeed?.value != null && obs.windDirection?.value != null) {
    wind = `${compassDirection(obs.windDirection.value)} ${kmhToMph(obs.windSpeed.value)} MPH`
  } else if (firstPeriod) {
    wind = `${firstPeriod.windDirection} ${firstPeriod.windSpeed}`.trim()
  }

  return {
    temperature: ov(temperature),
    condition: ov(obs?.textDescription || firstPeriod?.shortForecast || 'N/A'),
    feelsLike: ov(feelsLike),
    wind: ov(wind),
    humidity: ov(obs?.relativeHumidity?.value != null ? `${Math.round(obs.relativeHumidity.value)}%` : 'N/A'),
    chanceOfRain: ov(percent(firstPeriod?.probabilityOfPrecipitation) ?? 'N/A'),
    iconURL: obs?.icon ?? firstPeriod?.icon ?? null
  }
}

export function buildTodayForecast(periods: NWSForecastPeriod[]): TodayForecastData {
  // NWS drops the daytime period once it ends, so in the evening the first period is tonight
  // and the first daytime period is tomorrow.
  const isNight = periods.length > 0 && !periods[0].isDaytime
  const dayPeriod = periods.find((p) => p.isDaytime)
  const nightPeriod = periods.find((p) => !p.isDaytime)
  const main = isNight ? nightPeriod : (dayPeriod ?? nightPeriod)

  return {
    high: ov(dayPeriod ? `${dayPeriod.temperature}°` : 'N/A'),
    low: ov(nightPeriod ? `${nightPeriod.temperature}°` : 'N/A'),
    condition: ov(main?.shortForecast ?? 'N/A'),
    precipChance: ov(
      percent(main?.probabilityOfPrecipitation) ?? percent(nightPeriod?.probabilityOfPrecipitation) ?? 'N/A'
    ),
    wind: ov(main ? `${main.windDirection} ${main.windSpeed}`.trim() : 'N/A'),
    summary: ov(main?.detailedForecast ?? ''),
    iconURL: main?.icon ?? null,
    isNight
  }
}

export function buildSevenDay(periods: NWSForecastPeriod[]): DayForecastItem[] {
  const items: DayForecastItem[] = []
  let index = 0

  while (index < periods.length && items.length < 7) {
    const period = periods[index]
    const dayName = weekdayLabel(period.startTime) ?? period.name.toUpperCase()
    const shortDescription = ov(broadcastLabel(period.shortForecast))

    if (period.isDaytime) {
      const next = periods[index + 1] as NWSForecastPeriod | undefined
      const nightPeriod = next && !next.isDaytime ? next : null
      items.push({
        id: items.length,
        dayName,
        high: ov(`${period.temperature}°`),
        low: ov(nightPeriod ? `${nightPeriod.temperature}°` : 'N/A'),
        shortDescription,
        iconURL: period.icon || null
      })
      index += nightPeriod ? 2 : 1
    } else {
      items.push({
        id: items.length,
        dayName,
        high: ov('N/A'),
        low: ov(`${period.temperature}°`),
        shortDescription,
        iconURL: period.icon || null
      })
      index += 1
    }
  }
  return items
}

export function buildHourly(periods: NWSForecastPeriod[]): HourlyForecastItem[] {
  return periods.slice(0, 8).map((period) => ({
    id: period.number,
    time: hourLabel(period.startTime),
    temperature: `${period.temperature}°`,
    precipChance: percent(period.probabilityOfPrecipitation) ?? 'N/A',
    shortForecast: period.shortForecast,
    iconURL: period.icon || null
  }))
}

// Relevance comes from the alert's own GeoJSON geometry when NWS provides one; many products
// omit geometry in favor of zone codes, so "unknown" is a valid, honest result.
function alertRelevance(feature: NWSAlertFeature, latitude: number, longitude: number): AlertRelevance {
  if (!feature.geometry) return 'unknown'
  return geometryContains(feature.geometry, latitude, longitude) ? 'affectsLocation' : 'nearby'
}

export function buildAlerts(response: NWSAlertsResponse | null, latitude: number, longitude: number): WeatherAlert[] {
  const alerts = (response?.features ?? []).map((feature): WeatherAlert => {
    const props = feature.properties
    const parsed = parseAlert(props.description ?? null, props.instruction ?? null)
    return {
      id: feature.id,
      event: props.event,
      severity: props.severity,
      rawAreaDesc: props.areaDesc,
      rawDescription: props.description ?? '',
      rawInstruction: props.instruction ?? '',
      relevance: alertRelevance(feature, latitude, longitude),
      content: {
        title: ov(props.event),
        untilText: ov(broadcastUntilLabel(props.ends, props.expires)),
        whatToExpect: ov(whatToExpect(parsed)),
        whatToDo: ov(whatToDo(parsed)),
        affectedAreas: ov(broadcastAreas(props.areaDesc, latitude, longitude))
      }
    }
  })
  // Alerts confirmed to affect the configured location go first; none are discarded.
  const priority = (alert: WeatherAlert): number => (alert.relevance === 'affectsLocation' ? 0 : 1)
  return alerts.sort((a, b) => priority(a) - priority(b))
}

// MARK: - Merging (keeps manual overrides across refreshes)

export function mergeCurrentConditions(
  previous: CurrentConditionsData,
  automatic: CurrentConditionsData
): CurrentConditionsData {
  return {
    temperature: updatingAutomatic(previous.temperature, automatic.temperature.automatic),
    condition: updatingAutomatic(previous.condition, automatic.condition.automatic),
    feelsLike: updatingAutomatic(previous.feelsLike, automatic.feelsLike.automatic),
    wind: updatingAutomatic(previous.wind, automatic.wind.automatic),
    humidity: updatingAutomatic(previous.humidity, automatic.humidity.automatic),
    chanceOfRain: updatingAutomatic(previous.chanceOfRain, automatic.chanceOfRain.automatic),
    iconURL: automatic.iconURL
  }
}

export function mergeTodayForecast(previous: TodayForecastData, automatic: TodayForecastData): TodayForecastData {
  // Overrides written for the daytime forecast don't describe tonight (and vice versa).
  if (previous.isNight !== automatic.isNight) return automatic
  return {
    high: updatingAutomatic(previous.high, automatic.high.automatic),
    low: updatingAutomatic(previous.low, automatic.low.automatic),
    condition: updatingAutomatic(previous.condition, automatic.condition.automatic),
    precipChance: updatingAutomatic(previous.precipChance, automatic.precipChance.automatic),
    wind: updatingAutomatic(previous.wind, automatic.wind.automatic),
    summary: updatingAutomatic(previous.summary, automatic.summary.automatic),
    iconURL: automatic.iconURL,
    isNight: automatic.isNight
  }
}

export function mergeSevenDay(previous: DayForecastItem[], automatic: DayForecastItem[]): DayForecastItem[] {
  const previousByID = new Map(previous.map((item) => [item.id, item]))
  return automatic.map((item) => {
    const old = previousByID.get(item.id)
    // Once the forecast rolls over to a new day, an override written for the old day is dropped.
    if (!old || old.dayName !== item.dayName) return item
    return {
      ...item,
      high: updatingAutomatic(old.high, item.high.automatic),
      low: updatingAutomatic(old.low, item.low.automatic),
      shortDescription: updatingAutomatic(old.shortDescription, item.shortDescription.automatic)
    }
  })
}

export function mergeAlerts(previous: WeatherAlert[], automatic: WeatherAlert[]): WeatherAlert[] {
  const previousByID = new Map(previous.map((alert) => [alert.id, alert]))
  return automatic.map((alert) => {
    const old = previousByID.get(alert.id)
    if (!old) return alert
    return {
      ...alert,
      content: {
        title: updatingAutomatic(old.content.title, alert.content.title.automatic),
        untilText: updatingAutomatic(old.content.untilText, alert.content.untilText.automatic),
        whatToExpect: updatingAutomatic(old.content.whatToExpect, alert.content.whatToExpect.automatic),
        whatToDo: updatingAutomatic(old.content.whatToDo, alert.content.whatToDo.automatic),
        affectedAreas: updatingAutomatic(old.content.affectedAreas, alert.content.affectedAreas.automatic)
      }
    }
  })
}

// MARK: - Saved overrides (survive closing the app)

/** The overridable display models as last shown, kept so manual edits survive a restart. */
export interface SavedOverrides {
  /** Which location and local day the edits were written for; they apply to nothing else. */
  locationKey: string
  date: string
  current: CurrentConditionsData
  today: TodayForecastData
  sevenDay: DayForecastItem[]
  alerts: WeatherAlert[]
}

function isOverridable(value: unknown): value is OverridableValue {
  const v = value as OverridableValue | null
  return typeof v?.automatic === 'string' && (v.manualOverride === null || typeof v.manualOverride === 'string')
}

function haveOverridables(record: unknown, keys: string[]): boolean {
  return !!record && typeof record === 'object' && keys.every((key) => isOverridable((record as Record<string, unknown>)[key]))
}

const CURRENT_KEYS: (keyof CurrentConditionsData)[] = ['temperature', 'condition', 'feelsLike', 'wind', 'humidity', 'chanceOfRain']
const TODAY_KEYS: (keyof TodayForecastData)[] = ['high', 'low', 'condition', 'precipChance', 'wind', 'summary']
const DAY_KEYS: (keyof DayForecastItem)[] = ['high', 'low', 'shortDescription']
const ALERT_KEYS: (keyof AlertBroadcastContent)[] = ['title', 'untilText', 'whatToExpect', 'whatToDo', 'affectedAreas']

export function hasAnyOverride(data: Pick<SavedOverrides, 'current' | 'today' | 'sevenDay' | 'alerts'>): boolean {
  const values: OverridableValue[] = [
    ...CURRENT_KEYS.map((key) => data.current[key] as OverridableValue),
    ...TODAY_KEYS.map((key) => data.today[key] as OverridableValue),
    ...data.sevenDay.flatMap((day) => DAY_KEYS.map((key) => day[key] as OverridableValue)),
    ...data.alerts.flatMap((alert) => ALERT_KEYS.map((key) => alert.content[key]))
  ]
  return values.some((value) => value.manualOverride !== null)
}

/**
 * Saved edits are only reused for the same location on the same day, and only if every field
 * is intact; anything else is ignored rather than risking stale or broken text on air.
 */
export function usableSavedOverrides(raw: unknown, locationKey: string, date: string): SavedOverrides | null {
  const saved = raw as SavedOverrides | null
  if (!saved || saved.locationKey !== locationKey || saved.date !== date) return null
  const isIntact =
    haveOverridables(saved.current, CURRENT_KEYS) &&
    haveOverridables(saved.today, TODAY_KEYS) &&
    typeof saved.today.isNight === 'boolean' &&
    Array.isArray(saved.sevenDay) &&
    saved.sevenDay.every((day) => typeof day?.id === 'number' && typeof day.dayName === 'string' && haveOverridables(day, DAY_KEYS)) &&
    Array.isArray(saved.alerts) &&
    saved.alerts.every((alert) => typeof alert?.id === 'string' && haveOverridables(alert.content, ALERT_KEYS))
  return isIntact ? saved : null
}
