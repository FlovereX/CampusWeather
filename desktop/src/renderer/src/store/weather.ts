import { create } from 'zustand'
import { coalesced } from '../../../shared/serial'
import type { Result } from '../../../shared/ipc'
import type {
  CurrentConditionsData,
  DayForecastItem,
  HourlyForecastItem,
  LoadStatus,
  TodayForecastData,
  WeatherAlert
} from '../../../shared/models'
import {
  buildAlerts,
  buildCurrentConditions,
  buildHourly,
  buildSevenDay,
  buildTodayForecast,
  mergeAlerts,
  mergeCurrentConditions,
  mergeSevenDay,
  mergeTodayForecast,
  PLACEHOLDER_CURRENT,
  PLACEHOLDER_TODAY
} from '../../../shared/weather'
import { useSettings } from './settings'

/**
 * Orchestrates NWS data fetches and exposes broadcast-ready display models to the UI.
 * Manual overrides survive refreshes: new automatic values are merged into the existing fields.
 */
interface WeatherState {
  status: LoadStatus
  lastUpdated: number | null
  current: CurrentConditionsData
  today: TodayForecastData
  hourly: HourlyForecastItem[]
  sevenDay: DayForecastItem[]
  alerts: WeatherAlert[]
  /** NWS icon URL -> image data URL. */
  icons: Record<string, string>

  refresh(): Promise<void>
  setCurrent(update: (value: CurrentConditionsData) => CurrentConditionsData): void
  setToday(update: (value: TodayForecastData) => TodayForecastData): void
  setDay(id: number, update: (value: DayForecastItem) => DayForecastItem): void
  setAlert(id: string, update: (value: WeatherAlert) => WeatherAlert): void
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error)
  return result.value
}

let lastLocationKey: string | null = null

export const useWeather = create<WeatherState>()((set, get) => {
  async function prefetchIcons(): Promise<void> {
    const state = get()
    const urls = new Set(
      [
        state.current.iconURL,
        state.today.iconURL,
        ...state.hourly.map((item) => item.iconURL),
        ...state.sevenDay.map((item) => item.iconURL)
      ].filter((url): url is string => !!url && !state.icons[url])
    )
    const loaded = await Promise.all(
      [...urls].map(async (url) => [url, await window.csw.weather.icon(url).catch(() => null)] as const)
    )
    const icons = { ...get().icons }
    for (const [url, image] of loaded) {
      if (image) icons[url] = image
    }
    set({ icons })
  }

  async function refresh(): Promise<void> {
    const { latitude, longitude } = useSettings.getState()
    // Data (and any manual overrides) for a previous location must never appear under a new one,
    // even if this refresh fails.
    const locationKey = `${latitude},${longitude}`
    if (lastLocationKey !== null && lastLocationKey !== locationKey) {
      set({ current: PLACEHOLDER_CURRENT, today: PLACEHOLDER_TODAY, hourly: [], sevenDay: [], alerts: [], lastUpdated: null })
    }
    lastLocationKey = locationKey
    set({ status: { kind: 'loading' } })
    try {
      const points = unwrap(await window.csw.weather.points(latitude, longitude)).properties

      const [forecast, hourlyForecast, observation, alertsResponse] = await Promise.all([
        window.csw.weather.forecast(points.forecast).then(unwrap),
        window.csw.weather.forecast(points.forecastHourly).then(unwrap),
        // Observations and alerts are best-effort: the forecast alone still makes usable graphics.
        window.csw.weather.latestObservation(points.observationStations).then((r) => (r.ok ? r.value : null)),
        window.csw.weather.activeAlerts(latitude, longitude).then((r) => (r.ok ? r.value : null))
      ])

      const periods = forecast.properties.periods
      const previous = get()
      set({
        current: mergeCurrentConditions(previous.current, buildCurrentConditions(observation, periods)),
        today: mergeTodayForecast(previous.today, buildTodayForecast(periods)),
        sevenDay: mergeSevenDay(previous.sevenDay, buildSevenDay(periods)),
        hourly: buildHourly(hourlyForecast.properties.periods),
        alerts: mergeAlerts(previous.alerts, buildAlerts(alertsResponse, latitude, longitude))
      })

      await prefetchIcons()
      set({ lastUpdated: Date.now(), status: { kind: 'updated' } })
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : 'Weather data is temporarily unavailable.'
      set({ status: { kind: 'error', message } })
    }
  }

  return {
    status: { kind: 'idle' },
    lastUpdated: null,
    current: PLACEHOLDER_CURRENT,
    today: PLACEHOLDER_TODAY,
    hourly: [],
    sevenDay: [],
    alerts: [],
    icons: {},

    refresh: coalesced(refresh),
    setCurrent: (update) => set((state) => ({ current: update(state.current) })),
    setToday: (update) => set((state) => ({ today: update(state.today) })),
    setDay: (id, update) =>
      set((state) => ({ sevenDay: state.sevenDay.map((day) => (day.id === id ? update(day) : day)) })),
    setAlert: (id, update) =>
      set((state) => ({ alerts: state.alerts.map((alert) => (alert.id === id ? update(alert) : alert)) }))
  }
})
