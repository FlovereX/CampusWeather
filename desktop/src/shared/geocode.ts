/** One school (or place) found by the setup search. */
export interface SchoolMatch {
  name: string
  /** Full address line, to tell apart campuses with the same name. */
  detail: string
  /** Short "Name, City, ST" line suitable for the footer of a graphic. */
  locationLabel: string
  latitude: number
  longitude: number
}

/** Converts one OpenStreetMap Nominatim search result; null if it has no usable name or position. */
export function schoolMatchFromNominatim(raw: unknown): SchoolMatch | null {
  const entry = raw as {
    name?: unknown
    display_name?: unknown
    lat?: unknown
    lon?: unknown
    address?: Record<string, unknown>
  } | null
  const latitude = Number(entry?.lat)
  const longitude = Number(entry?.lon)
  const detail = typeof entry?.display_name === 'string' ? entry.display_name : ''
  const name = (typeof entry?.name === 'string' && entry.name.trim()) || detail.split(',')[0].trim()
  if (!name || entry?.lat == null || entry.lon == null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null
  }

  const address = entry.address ?? {}
  const city = [address.city, address.town, address.village, address.county].find(
    (part): part is string => typeof part === 'string' && part.length > 0
  )
  const stateCode = typeof address['ISO3166-2-lvl4'] === 'string' ? address['ISO3166-2-lvl4'].replace(/^US-/, '') : ''
  const state = stateCode || (typeof address.state === 'string' ? address.state : '')

  return {
    name,
    detail,
    locationLabel: [name, city, state].filter(Boolean).join(', '),
    latitude,
    longitude
  }
}
