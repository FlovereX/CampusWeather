const WEEKDAYS_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const WEEKDAYS_LONG = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']

/** Parses an ISO 8601 timestamp; returns null (never a guessed date) when it can't be read. */
export function parseISODate(isoString: string | null | undefined): Date | null {
  if (!isoString) return null
  const date = new Date(isoString)
  return Number.isNaN(date.getTime()) ? null : date
}

function hour12(date: Date): { hour: number; period: string } {
  const hours = date.getHours()
  return { hour: hours % 12 === 0 ? 12 : hours % 12, period: hours < 12 ? 'AM' : 'PM' }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** "3:05 PM" — formatted by hand so every platform produces identical broadcast text. */
export function formatShortTime(date: Date | number): string {
  const d = new Date(date)
  const { hour, period } = hour12(d)
  return `${hour}:${pad2(d.getMinutes())} ${period}`
}

/** "3:05:09 PM" */
export function formatMediumTime(date: Date | number): string {
  const d = new Date(date)
  const { hour, period } = hour12(d)
  return `${hour}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} ${period}`
}

/** "3 PM" */
export function hourLabel(isoString: string): string {
  const date = parseISODate(isoString)
  if (!date) return ''
  const { hour, period } = hour12(date)
  return `${hour} ${period}`
}

/** "MON" */
export function weekdayLabel(isoString: string): string | null {
  const date = parseISODate(isoString)
  return date ? WEEKDAYS_SHORT[date.getDay()] : null
}

/** "3:00 PM SATURDAY" */
export function timeAndWeekdayLabel(date: Date): string {
  return `${formatShortTime(date)} ${WEEKDAYS_LONG[date.getDay()]}`
}

/** "2026-09-02" in local time. */
export function localDateStamp(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function roundHalfAwayFromZero(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value))
}

export function celsiusToFahrenheit(celsius: number): number {
  return roundHalfAwayFromZero((celsius * 9) / 5 + 32)
}

export function kmhToMph(kmh: number): number {
  return roundHalfAwayFromZero(kmh * 0.621371)
}

/** Converts a degree heading into a compass abbreviation (N, NE, E, ...). */
export function compassDirection(degrees: number): string {
  const directions = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
  const index = roundHalfAwayFromZero(degrees / 22.5) % directions.length
  return directions[(index + directions.length) % directions.length]
}
