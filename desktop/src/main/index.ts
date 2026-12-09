import { app, BrowserWindow, ipcMain, Menu, screen, shell, type MenuItemConstructorOptions } from 'electron'
import { join } from 'node:path'
import { OUTPUT_WINDOW_NAME, type ExportItem } from '../shared/ipc'
import type { MercatorBoundingBox, PixelSize, RadarComposite } from '../shared/models'
import { Exporter } from './exporter'
import { searchSchools } from './geocodeService'
import {
  attachOutputWindow,
  closeOutputWindow,
  currentOutputDisplayId,
  enterOutputFullscreen,
  exitOutputFullscreen,
  handleDisplaysChanged,
  listDisplays,
  OUTPUT_WINDOW_OPTIONS,
  placeOutputWindow
} from './outputWindow'
import {
  fetchLatestFrameTime,
  fetchLatestMosaic,
  fetchMapTile,
  fetchRecentFrameTimes,
  fetchReflectivityFrame,
  loadComposite,
  pruneFrames,
  saveComposite
} from './radarService'
import { openUpdateDownloadPage, startUpdater, updateStatus } from './updater'
import { fetchActiveAlerts, fetchForecast, fetchIcon, fetchLatestObservation, fetchPoints } from './weatherService'

const PRELOAD_PATH = join(__dirname, '../preload/index.js')
const DEV_SERVER_URL = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']

let mainWindow: BrowserWindow | null = null

/** Loads the renderer bundle; `view` selects which root it mounts (control UI or export renderer). */
async function loadRenderer(window: BrowserWindow, view: string): Promise<void> {
  if (DEV_SERVER_URL) {
    await window.loadURL(`${DEV_SERVER_URL}?view=${view}`)
  } else {
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { view } })
  }
}

const exporter = new Exporter(() => mainWindow, PRELOAD_PATH, loadRenderer)

function sendToMain(channel: string, ...args: unknown[]): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
}

function createMainWindow(): void {
  const window = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1200,
    minHeight: 800,
    show: false,
    title: 'Campus Weather',
    webPreferences: {
      preload: PRELOAD_PATH,
      sandbox: true,
      contextIsolation: true,
      // Transitions, radar playback, and polling drive the on-air output from this window,
      // so they must keep exact timing even while it is covered or minimized.
      backgroundThrottling: false
    }
  })
  mainWindow = window

  window.once('ready-to-show', () => window.show())
  window.on('closed', () => {
    mainWindow = null
    closeOutputWindow()
    exporter.dispose()
  })

  // The only window the renderer may open is the Broadcast Output; everything else is refused.
  window.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && frameName === OUTPUT_WINDOW_NAME) {
      return { action: 'allow', overrideBrowserWindowOptions: OUTPUT_WINDOW_OPTIONS }
    }
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('did-create-window', (created) => {
    attachOutputWindow(created, {
      closed: () => sendToMain('output:closed'),
      fullscreenChanged: (isFullscreen) => sendToMain('output:fullscreen-changed', isFullscreen)
    })
  })
  // Reloading the app's own page is fine; navigating anywhere else is not.
  window.webContents.on('will-navigate', (event, url) => {
    if (url.split('#')[0] !== window.webContents.getURL().split('#')[0]) event.preventDefault()
  })

  void loadRenderer(window, 'control')
}

function buildMenu(): Menu | null {
  if (process.platform !== 'darwin') {
    // No menu bar on Windows/Linux in production; keep the default (with dev tools) from source.
    return app.isPackaged ? null : Menu.getApplicationMenu()
  }
  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    { role: 'editMenu' },
    ...(app.isPackaged ? [] : [{ role: 'viewMenu' } as MenuItemConstructorOptions]),
    { role: 'windowMenu' }
  ]
  return Menu.buildFromTemplate(template)
}

function registerIpc(): void {
  // Only the control window may drive services; the export renderer just receives scenes.
  const handle = (channel: string, handler: (...args: any[]) => unknown): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!mainWindow || event.sender !== mainWindow.webContents) {
        throw new Error('unauthorized sender')
      }
      return handler(...args)
    })
  }

  handle('app:version', () => app.getVersion())

  handle('updates:status', () => updateStatus())
  handle('updates:open-download-page', () => openUpdateDownloadPage())

  handle('geocode:search', (query: string) => searchSchools(String(query)))

  handle('weather:points', (latitude: number, longitude: number) => fetchPoints(Number(latitude), Number(longitude)))
  handle('weather:forecast', (url: string) => fetchForecast(String(url)))
  handle('weather:latest-observation', (url: string) => fetchLatestObservation(String(url)))
  handle('weather:active-alerts', (latitude: number, longitude: number) =>
    fetchActiveAlerts(Number(latitude), Number(longitude))
  )
  handle('weather:icon', (url: string) => fetchIcon(String(url)))

  handle('radar:latest-frame-time', () => fetchLatestFrameTime())
  handle('radar:recent-frame-times', (bbox: MercatorBoundingBox) => fetchRecentFrameTimes(bbox))
  handle('radar:frame', (bbox: MercatorBoundingBox, size: PixelSize, time: number | null, cache: boolean) =>
    fetchReflectivityFrame(bbox, size, time, cache)
  )
  handle('radar:latest-mosaic', (bbox: MercatorBoundingBox, size: PixelSize) => fetchLatestMosaic(bbox, size))
  handle('radar:prune-frames', (keepTimes: number[], olderThan: number) => pruneFrames(keepTimes, olderThan))
  handle('radar:map-tile', (z: number, x: number, y: number) => fetchMapTile(z, x, y))
  handle('radar:load-composite', () => loadComposite())
  handle('radar:save-composite', (composite: RadarComposite) => saveComposite(composite))

  handle('displays:list', () => listDisplays())

  handle('output:place', (displayId: number) => placeOutputWindow(Number(displayId)))
  handle('output:enter-fullscreen', (displayId: number) => enterOutputFullscreen(Number(displayId)))
  handle('output:exit-fullscreen', () => exitOutputFullscreen())
  handle('output:current-display-id', () => currentOutputDisplayId())

  handle('export:single', (item: ExportItem) => exporter.single(item))
  handle('export:all', (items: ExportItem[]) => exporter.all(items))
  handle('export:package', (items: ExportItem[]) => exporter.newscastPackage(items))
  handle('export:open-last-package-folder', () => exporter.openLastPackageFolder())
}

function watchDisplays(): void {
  const notify = (): void => {
    handleDisplaysChanged()
    sendToMain('displays:changed')
  }
  screen.on('display-added', notify)
  screen.on('display-removed', notify)
  screen.on('display-metrics-changed', notify)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.setAppUserModelId('dev.floverex.CampusWeather')

  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  // A single-window production tool: closing the control window ends the app on every platform.
  app.on('window-all-closed', () => app.quit())

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(buildMenu())
    registerIpc()
    watchDisplays()
    createMainWindow()
    startUpdater((status) => sendToMain('updates:changed', status))
  })
}
