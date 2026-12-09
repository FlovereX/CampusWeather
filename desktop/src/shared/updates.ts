/**
 * The GitHub repository whose Releases the app updates from.
 * Must match `publish` in electron-builder.yml.
 */
export const UPDATE_REPOSITORY = { owner: 'FlovereX', repo: 'CampusWeather' }

export type UpdateStatus =
  | { kind: 'none' }
  /** A newer version exists but must be installed by hand (macOS without a signed build). */
  | { kind: 'available'; version: string }
  /** A newer version is downloaded and installs itself the next time the app is closed. */
  | { kind: 'ready'; version: string }

function parseVersion(text: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim())
  return match ? match.slice(1).map(Number) : null
}

/** True only when both are plain x.y.z versions and `candidate` is strictly newer. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseVersion(candidate)
  const b = parseVersion(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i]
  }
  return false
}
