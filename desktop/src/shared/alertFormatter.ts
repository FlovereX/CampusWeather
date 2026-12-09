// Parses NWS's semi-structured alert text ("* WHAT...", "* WHERE...", etc.) into clean,
// broadcast-ready fields. Never invents content — only reformats what NWS already provided.

import { parseISODate, timeAndWeekdayLabel } from './formatting'

export interface ParsedAlertContent {
  what: string | null
  whereText: string | null
  when: string | null
  impacts: string | null
  instructions: string | null
}

/** Strips bullet markers and ellipses, and collapses whitespace/line breaks. */
function clean(text: string): string {
  return text
    .replaceAll('...', ' ')
    .replaceAll('*', '')
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .join(' ')
}

export function parseAlert(description: string | null, instruction: string | null): ParsedAlertContent {
  const sections: Record<string, string> = {}

  if (description) {
    let currentKey: string | null = null
    let currentText = ''
    const commit = (): void => {
      if (currentKey !== null) sections[currentKey] = clean(currentText)
    }

    for (const rawLine of description.split('\n')) {
      const line = rawLine.trim()
      if (line.startsWith('*')) {
        commit()
        const stripped = line.replace(/^[* ]+/, '')
        const ellipsis = stripped.indexOf('...')
        if (ellipsis !== -1) {
          currentKey = stripped.slice(0, ellipsis).toUpperCase()
          currentText = stripped.slice(ellipsis + 3)
        } else {
          currentKey = null
          currentText = ''
        }
      } else if (currentKey !== null && line.length > 0) {
        currentText += ' ' + line
      }
    }
    commit()
  }

  return {
    what: sections['WHAT'] ?? null,
    whereText: sections['WHERE'] ?? null,
    when: sections['WHEN'] ?? null,
    impacts: sections['IMPACTS'] ?? null,
    instructions: instruction === null ? null : clean(instruction)
  }
}

function extractNumbers(text: string): number[] {
  return (text.match(/\d+/g) ?? []).map(Number)
}

/**
 * Recognizes NWS's common heat-index phrasing and condenses it to
 * "Heat index values around 100–105°" using only numbers already in the text.
 */
function heatIndexRange(text: string): string | null {
  if (!text.toLowerCase().includes('heat index')) return null
  const numbers = extractNumbers(text)
  if (numbers.length === 0) return null
  const first = numbers[0]
  const last = numbers[numbers.length - 1]
  if (last !== first) {
    return `Heat index values around ${Math.min(first, last)}–${Math.max(first, last)}°`
  }
  return `Heat index values around ${first}°`
}

/**
 * Falls back to the sentence's first clause (up to the first comma) or a word-boundary
 * truncation — shortens without ever changing or adding meaning.
 */
function firstClause(text: string, maxLength: number): string {
  const comma = text.indexOf(',')
  if (comma >= 20 && comma <= maxLength) {
    return text.slice(0, comma)
  }
  if (text.length <= maxLength) return text
  const truncated = text.slice(0, maxLength)
  const lastSpace = truncated.lastIndexOf(' ')
  return (lastSpace !== -1 ? truncated.slice(0, lastSpace) : truncated) + '…'
}

/** Prefers the concise "WHAT" hazard statement; falls back to "IMPACTS" if WHAT is missing. */
export function whatToExpect(parsed: ParsedAlertContent): string {
  const raw = parsed.what || parsed.impacts
  if (!raw) return ''
  return heatIndexRange(raw) ?? firstClause(raw, 90)
}

function splitIntoClauses(sentence: string): string[] {
  return sentence
    .split(',')
    .map((clause) => {
      const trimmed = clause.trim()
      return trimmed.toLowerCase().startsWith('and ') ? trimmed.slice(4) : trimmed
    })
    .filter((clause) => clause.length > 0)
}

function capitalizeFirst(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1)
}

/**
 * Splits NWS's instruction paragraph into short, faithful action items (max 3) by breaking
 * each sentence into its comma-separated clauses, in the wording NWS already used.
 */
export function whatToDo(parsed: ParsedAlertContent, maxItems = 3): string {
  if (!parsed.instructions) return ''
  const sentences = parsed.instructions
    .split(/[.!]/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0)

  const actions: string[] = []
  for (const sentence of sentences) {
    actions.push(...splitIntoClauses(sentence))
    if (actions.length >= maxItems) break
  }
  return actions.slice(0, maxItems).map(capitalizeFirst).join(' • ')
}

// Approximate centroids for counties around Chattanooga (southeast Tennessee, northwest
// Georgia, northeast Alabama), where the app was first used. Elsewhere, areas keep NWS's order. Only used to rank
// display order — never to alter or drop official alert area data.
const COUNTY_CENTROIDS: Record<string, [latitude: number, longitude: number]> = {
  hamilton: [35.2, -85.2],
  bradley: [35.27, -84.87],
  marion: [35.03, -85.68],
  sequatchie: [35.42, -85.52],
  rhea: [35.61, -84.98],
  meigs: [35.52, -84.85],
  mcminn: [35.43, -84.62],
  polk: [35.17, -84.48],
  grundy: [35.36, -85.82],
  'van buren': [35.65, -85.45],
  warren: [35.68, -85.78],
  franklin: [35.18, -86.02],
  bledsoe: [35.6, -85.23],
  catoosa: [34.9, -85.1],
  walker: [34.75, -85.35],
  dade: [34.83, -85.53],
  whitfield: [34.78, -84.95],
  murray: [34.8, -84.75],
  chattooga: [34.47, -85.35],
  gordon: [34.5, -84.85],
  fannin: [34.87, -84.32],
  jackson: [34.75, -85.98],
  dekalb: [34.45, -85.83]
}

const COUNTY_TABLE_RADIUS_MILES = 150

function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const earthRadiusMiles = 3958.8
  const toRad = Math.PI / 180
  const dLat = (lat2 - lat1) * toRad
  const dLon = (lon2 - lon1) * toRad
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2
  return earthRadiusMiles * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function countyDistance(countyName: string, centerLatitude: number, centerLongitude: number): number {
  // NWS writes areas as "Hamilton", "Hamilton County", or "Hamilton, TN".
  const key = countyName.split(',')[0].toLowerCase().replaceAll(' county', '').trim()
  const centroid = COUNTY_CENTROIDS[key]
  // Counties outside the reference table keep their original relative order at the end.
  if (!centroid) return Number.MAX_VALUE
  const miles = haversineMiles(centerLatitude, centerLongitude, centroid[0], centroid[1])
  // County names repeat across states, so a match far from the configured location is a
  // different county: leave it in official order rather than ranking it.
  return miles <= COUNTY_TABLE_RADIUS_MILES ? miles : Number.MAX_VALUE
}

/**
 * Turns a raw semicolon-separated area list into a readable bullet list, ordered nearest-first
 * to the configured location and capped so it never overflows the graphic, e.g.
 * "Sequatchie; Polk; Hamilton; Bradley; Marion" -> "Hamilton • Bradley • Marion • Sequatchie + 1 additional county".
 */
export function broadcastAreas(
  rawAreaDesc: string,
  centerLatitude: number,
  centerLongitude: number,
  maxCounties = 4
): string {
  const counties = rawAreaDesc
    .split(';')
    .map((name) => name.trim())
    .filter((name) => name.length > 0)

  // Array.prototype.sort is stable, so equal distances keep the official NWS order.
  const prioritized = [...counties].sort((a, b) => {
    const da = countyDistance(a, centerLatitude, centerLongitude)
    const db = countyDistance(b, centerLatitude, centerLongitude)
    return da < db ? -1 : da > db ? 1 : 0
  })

  if (prioritized.length <= maxCounties) return prioritized.join(' • ')

  const remaining = prioritized.length - maxCounties
  return `${prioritized.slice(0, maxCounties).join(' • ')} + ${remaining} additional ${remaining === 1 ? 'county' : 'counties'}`
}

/**
 * Chooses the on-air "until" time from NWS's distinct alert timestamps: `ends` is the
 * forecaster's expected end of the hazard; `expires` (when the alert message itself lapses)
 * is only a fallback. Never fabricates a time.
 */
export function broadcastUntilLabel(ends: string | null | undefined, expires: string | null | undefined): string {
  const date = parseISODate(ends) ?? parseISODate(expires)
  return date ? timeAndWeekdayLabel(date) : 'UNTIL FURTHER NOTICE'
}

/** Builds a safe, alert-type-aware export filename, e.g. "Heat Advisory" -> "06_HEAT_ADVISORY.png". */
export function alertExportFileName(event: string): string {
  const sanitized = event
    .toUpperCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((part) => part.length > 0)
    .join('_')
  return `06_${sanitized || 'ALERT'}.png`
}
