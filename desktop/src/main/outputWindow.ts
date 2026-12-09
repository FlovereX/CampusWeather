import { screen, type BrowserWindow, type BrowserWindowConstructorOptions, type Display, type Rectangle } from 'electron'
import type { DisplayInfo } from '../shared/ipc'

// Owns the native side of the separate, chrome-less Broadcast Output window: which display it
// sits on and whether it fills that display above everything else. What it *shows* is rendered
// by the control window, so it can never contain editor UI, dialogs, or errors.

const WINDOWED_SIZE = { width: 960, height: 540 }

export const OUTPUT_WINDOW_OPTIONS: BrowserWindowConstructorOptions = {
  ...WINDOWED_SIZE,
  show: false,
  frame: false,
  // A true borderless window (square corners) that may cover the menu bar / taskbar.
  roundedCorners: false,
  enableLargerThanScreen: true,
  fullscreenable: false,
  // Otherwise a double-click on the (draggable) output would zoom it.
  maximizable: false,
  backgroundColor: '#000000',
  title: 'Broadcast Output'
}

export interface OutputEvents {
  closed(): void
  fullscreenChanged(isFullscreen: boolean): void
}

let window: BrowserWindow | null = null
let events: OutputEvents | null = null
let isFullscreen = false
let windowedBounds: Rectangle | null = null
let fullscreenDisplayId: number | null = null

/** Resolves a saved selection (0 = the operator's main display) to a connected display, never guessing. */
function resolveDisplay(displayId: number): Display | null {
  if (displayId === 0) return screen.getPrimaryDisplay()
  return screen.getAllDisplays().find((display) => display.id === displayId) ?? null
}

function centeredOn(display: Display): Rectangle {
  const area = display.workArea
  return {
    x: Math.round(area.x + (area.width - WINDOWED_SIZE.width) / 2),
    y: Math.round(area.y + (area.height - WINDOWED_SIZE.height) / 2),
    ...WINDOWED_SIZE
  }
}

export function listDisplays(): DisplayInfo[] {
  const primaryId = screen.getPrimaryDisplay().id
  return screen.getAllDisplays().map((display, index) => ({
    id: display.id,
    name: display.label || `Display ${index + 1}`,
    width: display.size.width,
    height: display.size.height,
    isPrimary: display.id === primaryId
  }))
}

export function attachOutputWindow(created: BrowserWindow, listeners: OutputEvents): void {
  window = created
  events = listeners
  isFullscreen = false
  windowedBounds = null
  fullscreenDisplayId = null
  created.setMenuBarVisibility(false)
  created.on('closed', () => {
    if (window !== created) return
    window = null
    isFullscreen = false
    listeners.closed()
  })
}

export function closeOutputWindow(): void {
  window?.destroy()
}

/**
 * Moves the output onto the selected display and brings it forward without stealing keyboard
 * focus from the operator. A dedicated broadcast display is filled edge to edge; on the
 * operator's main display it opens as a movable preview-sized window instead. Returns false
 * if that display isn't connected.
 */
export function placeOutputWindow(displayId: number): boolean {
  if (!window) return false
  const display = resolveDisplay(displayId)
  if (display) {
    if (isFullscreen) {
      fullscreenDisplayId = displayId
      window.setBounds(display.bounds)
    } else {
      window.setBounds(displayId === 0 ? centeredOn(display) : display.bounds)
    }
  } else if (!window.isVisible()) {
    // Selected display isn't connected — fall back rather than leaving the window off-screen.
    window.setBounds(centeredOn(screen.getPrimaryDisplay()))
  }
  window.showInactive()
  return display !== null
}

/**
 * Fills the selected display above the menu bar/dock/taskbar. Returns false if that display
 * isn't connected, so the output never silently takes over the main display instead.
 */
export function enterOutputFullscreen(displayId: number): boolean {
  const display = resolveDisplay(displayId)
  if (!window || !display) return false

  windowedBounds ??= window.getBounds()
  fullscreenDisplayId = displayId
  window.setAlwaysOnTop(true, 'screen-saver')
  window.setVisibleOnAllWorkspaces(true)
  window.setBounds(display.bounds)
  window.showInactive()
  setFullscreen(true)
  return true
}

export function exitOutputFullscreen(): void {
  if (!window) return
  window.setAlwaysOnTop(false)
  window.setVisibleOnAllWorkspaces(false)
  window.setBounds(windowedBounds ?? centeredOn(screen.getPrimaryDisplay()))
  windowedBounds = null
  fullscreenDisplayId = null
  setFullscreen(false)
}

function setFullscreen(value: boolean): void {
  if (isFullscreen === value) return
  isFullscreen = value
  events?.fullscreenChanged(value)
}

/** The display the output window is currently on, if it's open. */
export function currentOutputDisplayId(): number | null {
  return window ? screen.getDisplayMatching(window.getBounds()).id : null
}

/** If the broadcast display disconnects while fullscreen, drop out rather than take over the main display. */
export function handleDisplaysChanged(): void {
  if (isFullscreen && fullscreenDisplayId !== null && !resolveDisplay(fullscreenDisplayId)) {
    exitOutputFullscreen()
  }
}
