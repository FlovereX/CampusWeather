import { app } from 'electron'
import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Result } from '../shared/ipc'
import type {
  NWSAlertsResponse,
  NWSForecastResponse,
  NWSObservationResponse,
  NWSPointsResponse
} from '../shared/weather'
import { HttpStatusError, httpGet, isAllowedUrl, pngDataUrl } from './http'

// Talks to the free, keyless National Weather Service API (api.weather.gov).

const NWS_ORIGIN = 'https://api.weather.gov'

class WeatherServiceError extends Error {}

async function getJson(url: string, notFoundMessage?: string): Promise<unknown> {
  if (!isAllowedUrl(url, NWS_ORIGIN)) {
    throw new WeatherServiceError('The weather service URL was invalid.')
  }
  let response: Response
  try {
    response = await httpGet(url, 'application/geo+json')
  } catch (error) {
    if (error instanceof HttpStatusError) {
      if (error.status === 404 && notFoundMessage) throw new WeatherServiceError(notFoundMessage)
      throw new WeatherServiceError(`The weather service returned HTTP error ${error.status}.`)
    }
    throw new WeatherServiceError('The weather service returned an unexpected response.')
  }
  try {
    return await response.json()
  } catch {
    throw new WeatherServiceError('Could not read weather data.')
  }
}

function requireShape<T>(value: unknown, isValid: (candidate: any) => boolean): T {
  if (!isValid(value)) throw new WeatherServiceError('Could not read weather data.')
  return value as T
}

async function toResult<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await work() }
  } catch (error) {
    const message =
      error instanceof WeatherServiceError ? error.message : 'Weather data is temporarily unavailable.'
    return { ok: false, error: message }
  }
}

function pointPath(latitude: number, longitude: number): string {
  return `${latitude.toFixed(4)},${longitude.toFixed(4)}`
}

/** Discovers the forecast/hourly/station URLs for a location rather than hardcoding forecast offices. */
export function fetchPoints(latitude: number, longitude: number): Promise<Result<NWSPointsResponse>> {
  return toResult(async () =>
    requireShape<NWSPointsResponse>(
      await getJson(
        `${NWS_ORIGIN}/points/${pointPath(latitude, longitude)}`,
        'The National Weather Service has no forecast for this location. Check the coordinates in Settings (U.S. only).'
      ),
      (v) =>
        typeof v?.properties?.forecast === 'string' &&
        typeof v.properties.forecastHourly === 'string' &&
        typeof v.properties.observationStations === 'string'
    )
  )
}

export function fetchForecast(url: string): Promise<Result<NWSForecastResponse>> {
  return toResult(async () =>
    requireShape<NWSForecastResponse>(await getJson(url), (v) => Array.isArray(v?.properties?.periods))
  )
}

export function fetchLatestObservation(stationsUrl: string): Promise<Result<NWSObservationResponse>> {
  return toResult(async () => {
    const stations = requireShape<{ features: { id: string }[] }>(await getJson(stationsUrl), (v) =>
      Array.isArray(v?.features)
    )
    const station = stations.features[0]
    if (typeof station?.id !== 'string') {
      throw new WeatherServiceError('No observation stations were found for this location.')
    }
    return requireShape<NWSObservationResponse>(
      await getJson(`${station.id}/observations/latest`),
      (v) => typeof v?.properties?.temperature === 'object' && v.properties.temperature !== null
    )
  })
}

export function fetchActiveAlerts(latitude: number, longitude: number): Promise<Result<NWSAlertsResponse>> {
  return toResult(async () =>
    requireShape<NWSAlertsResponse>(
      await getJson(`${NWS_ORIGIN}/alerts/active?point=${pointPath(latitude, longitude)}`),
      (v) => Array.isArray(v?.features)
    )
  )
}

// MARK: - Icons

const iconMemoryCache = new Map<string, string>()

function iconCachePath(url: string): string {
  const name = createHash('sha256').update(url).digest('hex').slice(0, 32)
  return join(app.getPath('userData'), 'cache', 'icons', `${name}.png`)
}

/**
 * Downloads and caches NWS forecast icons (memory + disk). Best-effort: resolves to null
 * instead of throwing so a missing icon never blocks rendering or export.
 */
export async function fetchIcon(url: string): Promise<string | null> {
  if (!isAllowedUrl(url, NWS_ORIGIN)) return null
  const cached = iconMemoryCache.get(url)
  if (cached) return cached

  const path = iconCachePath(url)
  let bytes: Buffer | null = null
  try {
    if ((await stat(path)).size > 0) bytes = await readFile(path)
  } catch {
    // not cached yet
  }

  if (!bytes) {
    try {
      const response = await httpGet(url)
      bytes = Buffer.from(await response.arrayBuffer())
    } catch {
      return null
    }
    if (bytes.length === 0) return null
    // A failed disk write only costs a re-download next launch.
    await mkdir(dirname(path), { recursive: true })
      .then(() => writeFile(path, bytes as Buffer))
      .catch(() => undefined)
  }

  const dataUrl = pngDataUrl(bytes)
  iconMemoryCache.set(url, dataUrl)
  return dataUrl
}
