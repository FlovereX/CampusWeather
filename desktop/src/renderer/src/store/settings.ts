import { create } from 'zustand'
import {
  CHROMA_KEY_COLORS,
  CHROMA_KEYS,
  cleanFontName,
  DEFAULT_GRAPHIC_FONT,
  DEFAULT_RUNDOWN_ORDER,
  LIVE_GRAPHIC_NAMES,
  PRESENTER_POSITIONS,
  RADAR_COVERAGES,
  RUNDOWN_PRESETS,
  SAFE_AREAS,
  STANDBY_STYLES,
  TRANSITION_DURATIONS,
  TRANSITION_STYLES,
  type ChromaKey,
  type GraphicSettings,
  type GraphicTransitionStyle,
  type LiveGraphic,
  type Presenter,
  type PresenterPosition,
  type PresenterSafeArea,
  type RadarCoverage,
  type RundownPreset,
  type StandbyOutputStyle,
  type TransitionDuration
} from '../../../shared/models'

/** App-wide configuration, persisted locally on this computer. */
export interface Settings {
  /** False until first-run setup has been completed. */
  setupComplete: boolean
  schoolName: string
  /** Location line shown at the bottom of graphics. */
  locationName: string
  latitude: number
  longitude: number
  /** Show/brand name in the header of every graphic. */
  schoolDisplayName: string
  mapLabel: string
  safeArea: PresenterSafeArea
  radarCoverage: RadarCoverage
  radarShowLocationMarker: boolean
  /** 0 means "the operator's main display"; otherwise a system display ID. */
  broadcastDisplayID: number
  standbyOutputStyle: StandbyOutputStyle
  graphicTransition: GraphicTransitionStyle
  transitionDuration: TransitionDuration
  presenters: Presenter[]
  selectedPresenterID: string | null
  presenterPosition: PresenterPosition
  autoPresenterID: boolean
  includePresenterIDInExports: boolean
  /** Font family for all broadcast graphics: a built-in font or one installed on this computer. */
  graphicFont: string
  /** Draw live graphics on a solid key colour for a switcher to key over camera. */
  chromaKey: ChromaKey
  /** Show the developer credit on the live Broadcast Output. */
  showAttributionOnLive: boolean
  /** Show the developer credit on exported PNG graphics. */
  showAttributionOnExports: boolean
  /** Order of the configurable Live Rundown items. */
  rundownOrder: LiveGraphic[]
  /** Which Live Rundown items participate in NEXT/BACK navigation. */
  rundownEnabled: LiveGraphic[]
}

interface SettingsActions {
  update(patch: Partial<Settings>): void
  addPresenter(name: string, title: string): void
  removePresenter(id: string): void
  moveRundownItem(graphic: LiveGraphic, offset: -1 | 1): void
  setRundownEnabled(graphic: LiveGraphic, enabled: boolean): void
  /** Only changes which rundown items are enabled — never the order, never any weather data. */
  applyRundownPreset(preset: RundownPreset): void
}

const STORAGE_KEY = 'csw.settings'

// Placeholders only: first-run setup replaces the school, location, and branding before any
// weather is requested. The coordinates are the geographic center of the contiguous U.S.
function defaultSettings(): Settings {
  const presenters: Presenter[] = []
  return {
    setupComplete: false,
    schoolName: '',
    locationName: '',
    latitude: 39.8283,
    longitude: -98.5795,
    schoolDisplayName: '',
    mapLabel: 'CAMPUS',
    safeArea: 'none',
    radarCoverage: 'local',
    radarShowLocationMarker: true,
    broadcastDisplayID: 0,
    standbyOutputStyle: 'branded',
    graphicTransition: 'dissolve',
    transitionDuration: 'normal',
    presenters,
    selectedPresenterID: null,
    presenterPosition: 'left',
    autoPresenterID: false,
    includePresenterIDInExports: false,
    graphicFont: DEFAULT_GRAPHIC_FONT,
    chromaKey: 'off',
    showAttributionOnLive: true,
    showAttributionOnExports: true,
    rundownOrder: [...DEFAULT_RUNDOWN_ORDER],
    rundownEnabled: [...DEFAULT_RUNDOWN_ORDER]
  }
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback
}

function isLiveGraphic(value: unknown): value is LiveGraphic {
  return typeof value === 'string' && value in LIVE_GRAPHIC_NAMES
}

function isPresenter(value: any): value is Presenter {
  return typeof value?.id === 'string' && typeof value.name === 'string' && typeof value.title === 'string'
}

/** Reads saved settings field by field, so one unreadable value never discards the rest. */
function loadSettings(): Settings {
  const defaults = defaultSettings()
  let saved: Record<string, unknown>
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') ?? {}
  } catch {
    saved = {}
  }
  const text = (key: keyof Settings): string => (typeof saved[key] === 'string' ? saved[key] : defaults[key]) as string
  const number = (key: keyof Settings): number =>
    (typeof saved[key] === 'number' && Number.isFinite(saved[key]) ? saved[key] : defaults[key]) as number
  const flag = (key: keyof Settings): boolean =>
    (typeof saved[key] === 'boolean' ? saved[key] : defaults[key]) as boolean

  const presenters = Array.isArray(saved.presenters) ? saved.presenters.filter(isPresenter) : defaults.presenters

  let rundownOrder = defaults.rundownOrder
  if (Array.isArray(saved.rundownOrder)) {
    rundownOrder = [...new Set(saved.rundownOrder.filter(isLiveGraphic))]
    // Keep any rundown item added by a newer version rather than silently dropping it.
    for (const item of DEFAULT_RUNDOWN_ORDER) {
      if (!rundownOrder.includes(item)) rundownOrder.push(item)
    }
  }

  return {
    setupComplete: flag('setupComplete'),
    schoolName: text('schoolName'),
    mapLabel: text('mapLabel'),
    locationName: text('locationName'),
    latitude: number('latitude'),
    longitude: number('longitude'),
    schoolDisplayName: text('schoolDisplayName'),
    safeArea: oneOf(saved.safeArea, SAFE_AREAS, defaults.safeArea),
    radarCoverage: oneOf(saved.radarCoverage, RADAR_COVERAGES, defaults.radarCoverage),
    radarShowLocationMarker: flag('radarShowLocationMarker'),
    broadcastDisplayID: number('broadcastDisplayID'),
    standbyOutputStyle: oneOf(saved.standbyOutputStyle, STANDBY_STYLES, defaults.standbyOutputStyle),
    graphicTransition: oneOf(saved.graphicTransition, TRANSITION_STYLES, defaults.graphicTransition),
    transitionDuration: oneOf(saved.transitionDuration, TRANSITION_DURATIONS, defaults.transitionDuration),
    presenters,
    selectedPresenterID:
      typeof saved.selectedPresenterID === 'string' ? saved.selectedPresenterID : (presenters[0]?.id ?? null),
    presenterPosition: oneOf(saved.presenterPosition, PRESENTER_POSITIONS, defaults.presenterPosition),
    autoPresenterID: flag('autoPresenterID'),
    includePresenterIDInExports: flag('includePresenterIDInExports'),
    graphicFont: cleanFontName(text('graphicFont')) || defaults.graphicFont,
    chromaKey: oneOf(saved.chromaKey, CHROMA_KEYS, defaults.chromaKey),
    showAttributionOnLive: flag('showAttributionOnLive'),
    showAttributionOnExports: flag('showAttributionOnExports'),
    rundownOrder,
    rundownEnabled: Array.isArray(saved.rundownEnabled)
      ? saved.rundownEnabled.filter(isLiveGraphic)
      : defaults.rundownEnabled
  }
}

export const useSettings = create<Settings & SettingsActions>()((set) => ({
  ...loadSettings(),

  update: (patch) => set(patch),

  addPresenter: (name, title) =>
    set((state) => {
      const trimmedName = name.trim()
      if (!trimmedName) return state
      const presenter: Presenter = {
        id: crypto.randomUUID(),
        name: trimmedName,
        title: title.trim() || 'WEATHER'
      }
      return {
        presenters: [...state.presenters, presenter],
        selectedPresenterID: state.selectedPresenterID ?? presenter.id
      }
    }),

  removePresenter: (id) =>
    set((state) => {
      const presenters = state.presenters.filter((presenter) => presenter.id !== id)
      return {
        presenters,
        selectedPresenterID: state.selectedPresenterID === id ? (presenters[0]?.id ?? null) : state.selectedPresenterID
      }
    }),

  moveRundownItem: (graphic, offset) =>
    set((state) => {
      const order = [...state.rundownOrder]
      const from = order.indexOf(graphic)
      const to = from + offset
      if (from === -1 || to < 0 || to >= order.length) return state
      ;[order[from], order[to]] = [order[to], order[from]]
      return { rundownOrder: order }
    }),

  setRundownEnabled: (graphic, enabled) =>
    set((state) => ({
      rundownEnabled: enabled
        ? [...new Set([...state.rundownEnabled, graphic])]
        : state.rundownEnabled.filter((item) => item !== graphic)
    })),

  applyRundownPreset: (preset) =>
    set({ rundownEnabled: [...(RUNDOWN_PRESETS.find((p) => p.id === preset)?.enabled ?? [])] })
}))

useSettings.subscribe((state) => {
  const saved = Object.fromEntries(Object.entries(state).filter(([, value]) => typeof value !== 'function'))
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
  } catch {
    // Settings still apply for this session even if they can't be saved.
  }
})

/** The presenter chosen for the current broadcast; falls back to the first saved presenter. */
export function selectedPresenter(settings: Pick<Settings, 'presenters' | 'selectedPresenterID'>): Presenter | null {
  return settings.presenters.find((p) => p.id === settings.selectedPresenterID) ?? settings.presenters[0] ?? null
}

/**
 * What a graphic needs to draw itself, for the live Broadcast Output or for an exported PNG.
 * The two differ only in whether the developer credit is shown.
 */
export function graphicSettings(settings: Settings, target: 'live' | 'export'): GraphicSettings {
  return {
    schoolDisplayName: settings.schoolDisplayName,
    locationName: settings.locationName,
    mapLabel: settings.mapLabel,
    safeArea: settings.safeArea,
    standbyOutputStyle: settings.standbyOutputStyle,
    radarShowLocationMarker: settings.radarShowLocationMarker,
    showAttribution: target === 'live' ? settings.showAttributionOnLive : settings.showAttributionOnExports,
    fontFamily: settings.graphicFont,
    // Exported PNGs always keep the full background; keying only applies to the live signal.
    keyColor: target === 'live' ? CHROMA_KEY_COLORS[settings.chromaKey] : null
  }
}

/** Whether setup has been reopened from Settings (first-run setup is driven by `setupComplete`). */
export const useSetupFlow = create<{ isOpen: boolean; setOpen(isOpen: boolean): void }>()((set) => ({
  isOpen: false,
  setOpen: (isOpen) => set({ isOpen })
}))
