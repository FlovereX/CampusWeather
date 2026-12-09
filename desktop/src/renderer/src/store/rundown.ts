import { create } from 'zustand'
import type { LiveGraphic, WeatherAlert } from '../../../shared/models'
import { useOutput } from './live'
import { useSettings } from './settings'
import { useWeather } from './weather'

// Rundown navigation and clicker/keyboard control. Lives outside any one screen so the show
// can be driven no matter where the operator is in the app.

interface LiveControlState {
  /** Whether keyboard/clicker input can currently reach the app (one of its windows has focus). */
  isInputActive: boolean
  lastControlKey: string | null
  /** An alert that appeared since the last refresh and hasn't been taken or dismissed yet. */
  pendingNewAlert: WeatherAlert | null
}

export const useLiveControl = create<LiveControlState>()(() => ({
  isInputActive: document.hasFocus(),
  lastControlKey: null,
  pendingNewAlert: null
}))

const NEXT_KEYS: Record<string, string> = {
  ' ': 'Space',
  Enter: 'Enter',
  ArrowRight: 'Right Arrow',
  PageDown: 'Page Down'
}
const BACK_KEYS: Record<string, string> = { ArrowLeft: 'Left Arrow', PageUp: 'Page Up' }
const DIRECT_KEYS: Record<string, LiveGraphic> = {
  '1': 'current',
  '2': 'today',
  '3': 'hourly',
  '4': 'radar',
  '5': 'sevenDay',
  '6': 'alert',
  '0': 'standby'
}

/** Takes a graphic to air. Alert uses the given alert, or the highest-priority active one. */
export function takeGraphic(graphic: LiveGraphic, specificAlert?: WeatherAlert): void {
  if (graphic === 'alert') {
    const alert = specificAlert ?? useWeather.getState().alerts[0]
    if (alert) useOutput.getState().take('alert', alert)
  } else {
    useOutput.getState().take(graphic)
  }
}

/**
 * The single canonical rundown used by NEXT/BACK, keyboard shortcuts, and clicker input.
 * Built from the operator's saved order + enable toggles, filtered by real data availability
 * (Alert only when an active alert exists). The on-air item is always kept in even if it was
 * just disabled, so disabling it never cuts away — it drops out once the operator moves on.
 */
function effectiveRundown(): LiveGraphic[] {
  const { rundownOrder, rundownEnabled } = useSettings.getState()
  const current = useOutput.getState().currentGraphic
  const hasActiveAlert = useWeather.getState().alerts.length > 0
  return rundownOrder.filter((graphic) => {
    if (graphic === current) return true
    if (!rundownEnabled.includes(graphic)) return false
    return graphic === 'alert' ? hasActiveAlert : true
  })
}

export function rundownTarget(step: 1 | -1): LiveGraphic {
  const rundown = effectiveRundown()
  const index = rundown.indexOf(useOutput.getState().currentGraphic)
  if (index === -1) return rundown[0] ?? 'current'
  return rundown[(index + step + rundown.length) % rundown.length]
}

/** True while a text-entry control has keyboard focus, so shortcuts never hijack typing. */
function isEditingText(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'button'].includes(target.type)
  return target.isContentEditable || ['TEXTAREA', 'SELECT'].includes(target.tagName)
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || isEditingText(event.target)) return
  if (document.querySelector('.modal-backdrop, .setup-overlay')) return
  const direct = DIRECT_KEYS[event.key]
  const label = NEXT_KEYS[event.key] ?? BACK_KEYS[event.key]
  if (!direct && !label) return

  const onLiveScreen = document.querySelector('[data-live-screen]') !== null
  if (!onLiveScreen && event.currentTarget === window) {
    // Elsewhere in the app, only drive the show while the output is open, and never take a
    // key away from a focused control. Page Up/Down (what most clickers send) always count.
    if (useOutput.getState().outputWindow === null) return
    const isClickerKey = event.key === 'PageDown' || event.key === 'PageUp'
    if (!isClickerKey && event.target !== document.body) return
  }

  event.preventDefault()
  // A focused button or switch would otherwise also activate on Space/Enter and act twice.
  if (onLiveScreen && event.target instanceof HTMLElement && event.target !== document.body) event.target.blur()

  if (direct) {
    takeGraphic(direct)
  } else {
    useLiveControl.setState({ lastControlKey: label })
    takeGraphic(rundownTarget(event.key in NEXT_KEYS ? 1 : -1))
  }
}

function updateInputActive(): void {
  const outputWindow = useOutput.getState().outputWindow
  const isInputActive = document.hasFocus() || (!!outputWindow && !outputWindow.closed && outputWindow.document.hasFocus())
  if (isInputActive !== useLiveControl.getState().isInputActive) useLiveControl.setState({ isInputActive })
}

/**
 * Listens for clicker/keyboard control in a window of the app. Both the control window and the
 * output window are attached, so the clicker keeps working if the operator clicks on the output.
 */
export function attachControlInput(target: Window): void {
  target.addEventListener('keydown', onKeyDown)
  target.addEventListener('focus', updateInputActive)
  // Focus moving between the app's own windows blurs one just before focusing the other.
  target.addEventListener('blur', () => void setTimeout(updateInputActive, 50))
  updateInputActive()
}
