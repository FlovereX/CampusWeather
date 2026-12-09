import type { Result } from '../shared/ipc'
import { schoolMatchFromNominatim, type SchoolMatch } from '../shared/geocode'
import { httpGet } from './http'

// School lookup for first-run setup, using OpenStreetMap's Nominatim search. Its usage policy
// allows at most one request per second and no search-as-you-type, so searches only run when
// the user submits one and are spaced out here.

const MIN_INTERVAL_MS = 1100
let lastRequestAt = 0

export async function searchSchools(query: string): Promise<Result<SchoolMatch[]>> {
  const trimmed = query.trim().slice(0, 200)
  if (!trimmed) return { ok: true, value: [] }

  const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now()
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  lastRequestAt = Date.now()

  try {
    const params = new URLSearchParams({
      q: trimmed,
      format: 'jsonv2',
      // The National Weather Service only covers the United States.
      countrycodes: 'us',
      limit: '8',
      addressdetails: '1'
    })
    const response = await httpGet(`https://nominatim.openstreetmap.org/search?${params}`, 'application/json')
    const results = (await response.json()) as unknown
    if (!Array.isArray(results)) throw new Error('unexpected response')
    return {
      ok: true,
      value: results.map(schoolMatchFromNominatim).filter((match): match is SchoolMatch => match !== null)
    }
  } catch {
    return { ok: false, error: 'School search is unavailable right now. You can enter the details by hand below.' }
  }
}
