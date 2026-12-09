import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { localDateStamp } from '../shared/formatting'
import type { ExportItem, PackageResult } from '../shared/ipc'
import { CANVAS_HEIGHT, CANVAS_WIDTH, type GraphicScene } from '../shared/models'

// Renders broadcast graphics to exact 1920x1080 PNG files. Each graphic is drawn by a hidden
// offscreen copy of the renderer (the same components used on air) and captured directly —
// never a screenshot of the operator's window — so the output is identical on every display.

const RENDER_TIMEOUT_MS = 15_000

export type RendererLoader = (window: BrowserWindow, view: string) => Promise<void>

function pngDimensions(png: Buffer): { width: number; height: number } | null {
  if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47) return null
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

class SceneRenderer {
  private window: BrowserWindow | null = null
  private nextId = 1

  constructor(
    private readonly preloadPath: string,
    private readonly loadRenderer: RendererLoader
  ) {}

  private async open(): Promise<BrowserWindow> {
    if (this.window && !this.window.isDestroyed()) return this.window

    const window = new BrowserWindow({
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      useContentSize: true,
      show: false,
      frame: false,
      enableLargerThanScreen: true,
      webPreferences: { preload: this.preloadPath, offscreen: true, sandbox: true, contextIsolation: true }
    })
    this.window = window

    const hello = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        ipcMain.off('render:hello', onHello)
        reject(new Error('export renderer did not start'))
      }, RENDER_TIMEOUT_MS)
      const onHello = (event: Electron.IpcMainEvent): void => {
        if (event.sender !== window.webContents) return
        clearTimeout(timer)
        ipcMain.off('render:hello', onHello)
        resolve()
      }
      ipcMain.on('render:hello', onHello)
    })
    await Promise.all([this.loadRenderer(window, 'render'), hello])
    return window
  }

  /** Returns PNG data only if the result is exactly 1920x1080. */
  async render(scene: GraphicScene): Promise<Buffer | null> {
    try {
      const window = await this.open()
      const id = this.nextId++

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          ipcMain.off('render:ready', onReady)
          reject(new Error('export render timed out'))
        }, RENDER_TIMEOUT_MS)
        const onReady = (event: Electron.IpcMainEvent, readyId: number): void => {
          if (event.sender !== window.webContents || readyId !== id) return
          clearTimeout(timer)
          ipcMain.off('render:ready', onReady)
          resolve()
        }
        ipcMain.on('render:ready', onReady)
        window.webContents.send('render:scene', id, scene)
      })

      let image = await window.webContents.capturePage({ x: 0, y: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT })
      let png = image.toPNG()
      let size = pngDimensions(png)
      if (size && (size.width !== CANVAS_WIDTH || size.height !== CANVAS_HEIGHT)) {
        // High-DPI capture: same 16:9 picture at a multiple of the target; scale to exact pixels.
        image = image.resize({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT, quality: 'best' })
        png = image.toPNG({ scaleFactor: 1 })
        size = pngDimensions(png)
      }
      return size?.width === CANVAS_WIDTH && size.height === CANVAS_HEIGHT ? png : null
    } catch {
      return null
    }
  }

  dispose(): void {
    if (this.window && !this.window.isDestroyed()) this.window.destroy()
    this.window = null
  }
}

export class Exporter {
  private readonly renderer: SceneRenderer
  private lastPackageFolder: string | null = null
  private busy = false

  constructor(
    private readonly getParent: () => BrowserWindow | null,
    preloadPath: string,
    loadRenderer: RendererLoader
  ) {
    this.renderer = new SceneRenderer(preloadPath, loadRenderer)
  }

  dispose(): void {
    this.renderer.dispose()
  }

  private async exclusively<T>(fallback: T, work: (parent: BrowserWindow) => Promise<T>): Promise<T> {
    const parent = this.getParent()
    if (this.busy || !parent) return fallback
    this.busy = true
    try {
      return await work(parent)
    } finally {
      this.busy = false
      this.renderer.dispose()
    }
  }

  private async chooseFolder(parent: BrowserWindow, title: string): Promise<string | null> {
    const result = await dialog.showOpenDialog(parent, {
      title,
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]
  }

  private async writeAll(folder: string, items: ExportItem[]): Promise<string[]> {
    const written: string[] = []
    for (const item of items) {
      const fileName = basename(item.fileName)
      if (!fileName.toLowerCase().endsWith('.png')) continue
      const png = await this.renderer.render(item.scene)
      if (!png) continue
      try {
        await writeFile(join(folder, fileName), png)
        written.push(fileName)
      } catch {
        // skip this graphic; the caller reports how many succeeded
      }
    }
    return written
  }

  single(item: ExportItem): Promise<boolean> {
    return this.exclusively(false, async (parent) => {
      const result = await dialog.showSaveDialog(parent, {
        title: 'Export Broadcast Graphic',
        defaultPath: basename(item.fileName),
        filters: [{ name: 'PNG Image', extensions: ['png'] }],
        properties: ['createDirectory']
      })
      if (result.canceled || !result.filePath) return false
      const png = await this.renderer.render(item.scene)
      if (!png) return false
      try {
        await writeFile(result.filePath, png)
        return true
      } catch {
        return false
      }
    })
  }

  all(items: ExportItem[]): Promise<number> {
    return this.exclusively(0, async (parent) => {
      const folder = await this.chooseFolder(parent, 'Choose Export Folder')
      return folder ? (await this.writeAll(folder, items)).length : 0
    })
  }

  /** Exports the full newscast package into a dated subfolder of a user-chosen destination. */
  newscastPackage(items: ExportItem[]): Promise<PackageResult | null> {
    return this.exclusively<PackageResult | null>(null, async (parent) => {
      const chosen = await this.chooseFolder(parent, 'Choose Newscast Package Destination')
      if (!chosen) return null
      const folder = join(chosen, `CampusWeather_${localDateStamp(new Date())}`)
      try {
        await mkdir(folder, { recursive: true })
      } catch {
        return null
      }
      const fileNames = await this.writeAll(folder, items)
      if (fileNames.length === 0) return null
      this.lastPackageFolder = folder
      return { folder, fileNames }
    })
  }

  async openLastPackageFolder(): Promise<void> {
    if (this.lastPackageFolder) await shell.openPath(this.lastPackageFolder)
  }
}
