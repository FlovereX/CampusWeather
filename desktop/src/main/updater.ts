import { app, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import { isNewerVersion, UPDATE_REPOSITORY, type UpdateStatus } from '../shared/updates'
import { httpGet } from './http'

// Keeps the app current from GitHub Releases without operator involvement.
//
// Windows: new versions download in the background and install when the app is closed —
// never mid-session, so an update can't interrupt a newscast.
// macOS: silent installs require an Apple-signed build, so the app only reports that a new
// version exists and offers the download page.

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
const RELEASES_URL = `https://github.com/${UPDATE_REPOSITORY.owner}/${UPDATE_REPOSITORY.repo}/releases/latest`

let status: UpdateStatus = { kind: 'none' }
let notify: (status: UpdateStatus) => void = () => undefined

function setStatus(next: UpdateStatus): void {
  status = next
  notify(next)
}

export function updateStatus(): UpdateStatus {
  return status
}

export async function openUpdateDownloadPage(): Promise<void> {
  await shell.openExternal(RELEASES_URL)
}

async function checkLatestRelease(): Promise<void> {
  const { owner, repo } = UPDATE_REPOSITORY
  const response = await httpGet(
    `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
    'application/vnd.github+json'
  )
  const tag = ((await response.json()) as { tag_name?: unknown }).tag_name
  if (typeof tag === 'string' && isNewerVersion(tag, app.getVersion())) {
    setStatus({ kind: 'available', version: tag.replace(/^v/, '') })
  }
}

function check(): void {
  // An update check must never surface an error to the operator; the next check retries.
  const work = process.platform === 'win32' ? autoUpdater.checkForUpdates() : checkLatestRelease()
  work.catch(() => undefined)
}

export function startUpdater(onStatusChanged: (status: UpdateStatus) => void): void {
  notify = onStatusChanged
  if (!app.isPackaged) return

  if (process.platform === 'win32') {
    autoUpdater.setFeedURL({ provider: 'github', ...UPDATE_REPOSITORY })
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.on('update-downloaded', (info) => setStatus({ kind: 'ready', version: info.version }))
    autoUpdater.on('error', () => undefined)
  }

  check()
  setInterval(check, CHECK_INTERVAL_MS)
}
