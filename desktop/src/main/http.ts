import { net } from 'electron'

// NWS, NOAA, and OpenStreetMap all ask clients to identify themselves with a descriptive
// User-Agent and a contact method instead of an API key.
export const USER_AGENT =
  'CampusWeatherApp/1.0 (college TV production weather graphics; contact: support@floverex.dev)'

export class HttpStatusError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}

/** GET through Chromium's network stack (so system proxy settings apply); throws on non-2xx. */
export async function httpGet(url: string, accept?: string, timeoutMs = 20_000): Promise<Response> {
  const headers: Record<string, string> = { 'User-Agent': USER_AGENT }
  if (accept) headers['Accept'] = accept
  const response = await net.fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new HttpStatusError(response.status)
  return response
}

export function isAllowedUrl(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin
  } catch {
    return false
  }
}

export function pngDataUrl(bytes: Buffer): string {
  return `data:image/png;base64,${bytes.toString('base64')}`
}
