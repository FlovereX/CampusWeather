import { contextBridge, ipcRenderer } from 'electron'
import type { CswApi } from '../shared/ipc'

function subscribe(channel: string, listener: (...args: any[]) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, ...args: unknown[]): void => listener(...args)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.off(channel, handler)
}

const api: CswApi = {
  app: {
    version: () => ipcRenderer.invoke('app:version')
  },
  updates: {
    status: () => ipcRenderer.invoke('updates:status'),
    onChanged: (listener) => subscribe('updates:changed', listener),
    openDownloadPage: () => ipcRenderer.invoke('updates:open-download-page')
  },
  geocode: {
    search: (query) => ipcRenderer.invoke('geocode:search', query)
  },
  weather: {
    points: (latitude, longitude) => ipcRenderer.invoke('weather:points', latitude, longitude),
    forecast: (url) => ipcRenderer.invoke('weather:forecast', url),
    latestObservation: (stationsUrl) => ipcRenderer.invoke('weather:latest-observation', stationsUrl),
    activeAlerts: (latitude, longitude) => ipcRenderer.invoke('weather:active-alerts', latitude, longitude),
    icon: (url) => ipcRenderer.invoke('weather:icon', url)
  },
  radar: {
    latestFrameTime: () => ipcRenderer.invoke('radar:latest-frame-time'),
    recentFrameTimes: (bbox) => ipcRenderer.invoke('radar:recent-frame-times', bbox),
    frame: (bbox, size, time, cache) => ipcRenderer.invoke('radar:frame', bbox, size, time, cache),
    latestMosaic: (bbox, size) => ipcRenderer.invoke('radar:latest-mosaic', bbox, size),
    pruneFrames: (keepTimes, olderThan) => ipcRenderer.invoke('radar:prune-frames', keepTimes, olderThan),
    mapTile: (z, x, y) => ipcRenderer.invoke('radar:map-tile', z, x, y),
    loadComposite: () => ipcRenderer.invoke('radar:load-composite'),
    saveComposite: (composite) => ipcRenderer.invoke('radar:save-composite', composite)
  },
  displays: {
    list: () => ipcRenderer.invoke('displays:list'),
    onChanged: (listener) => subscribe('displays:changed', listener)
  },
  output: {
    place: (displayId) => ipcRenderer.invoke('output:place', displayId),
    enterFullscreen: (displayId) => ipcRenderer.invoke('output:enter-fullscreen', displayId),
    exitFullscreen: () => ipcRenderer.invoke('output:exit-fullscreen'),
    currentDisplayId: () => ipcRenderer.invoke('output:current-display-id'),
    onClosed: (listener) => subscribe('output:closed', listener),
    onFullscreenChanged: (listener) => subscribe('output:fullscreen-changed', listener)
  },
  exporter: {
    single: (item) => ipcRenderer.invoke('export:single', item),
    all: (items) => ipcRenderer.invoke('export:all', items),
    newscastPackage: (items) => ipcRenderer.invoke('export:package', items),
    openLastPackageFolder: () => ipcRenderer.invoke('export:open-last-package-folder')
  },
  render: {
    onScene: (listener) => subscribe('render:scene', listener),
    hello: () => ipcRenderer.send('render:hello'),
    ready: (id) => ipcRenderer.send('render:ready', id)
  }
}

contextBridge.exposeInMainWorld('csw', api)
