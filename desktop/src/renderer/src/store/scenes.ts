import type { ExportItem } from '../../../shared/ipc'
import type { GraphicScene, SceneContent, WeatherAlert } from '../../../shared/models'
import { alertExportFileName } from '../../../shared/alertFormatter'
import { cur } from '../../../shared/overridable'
import { useRadar } from './radar'
import { graphicSettings, selectedPresenter, useSettings } from './settings'
import { useWeather } from './weather'

/** The sidebar sections that correspond to an exportable broadcast graphic. */
export type ExportSection = 'current' | 'today' | 'hourly' | 'sevenDay' | 'radar'

const EXPORT_SECTIONS: ExportSection[] = ['current', 'today', 'hourly', 'sevenDay', 'radar']

const FILE_NAMES: Record<ExportSection, string> = {
  current: '01_CURRENT.png',
  today: '02_TODAY.png',
  hourly: '03_HOURLY.png',
  sevenDay: '04_7DAY.png',
  radar: '05_RADAR.png'
}

export function isExportSection(section: string): section is ExportSection {
  return (EXPORT_SECTIONS as string[]).includes(section)
}

function makeScene(content: SceneContent): GraphicScene {
  const settings = useSettings.getState()
  const presenter = selectedPresenter(settings)
  return {
    content,
    settings: graphicSettings(settings, 'export'),
    icons: useWeather.getState().icons,
    // Off by default so PNGs never silently carry a presenter's name.
    presenterOverlay:
      settings.includePresenterIDInExports && presenter ? { presenter, position: settings.presenterPosition } : null
  }
}

/** Snapshot of everything needed to export a section right now; null if it has nothing to show. */
export function exportItemFor(section: ExportSection): ExportItem | null {
  const weather = useWeather.getState()
  const radar = useRadar.getState()
  let content: SceneContent
  switch (section) {
    case 'current':
      content = {
        kind: 'current',
        data: weather.current,
        todayHigh: cur(weather.today.high),
        tonightLow: cur(weather.today.low),
        isNight: weather.today.isNight
      }
      break
    case 'today':
      content = { kind: 'today', data: weather.today }
      break
    case 'hourly':
      content = { kind: 'hourly', items: weather.hourly }
      break
    case 'sevenDay':
      content = { kind: 'sevenDay', items: weather.sevenDay }
      break
    case 'radar':
      if (!radar.composite) return null
      content = {
        kind: 'radar',
        composite: radar.composite,
        isShowingCachedComposite: radar.isShowingCachedComposite
      }
      break
  }
  return { fileName: FILE_NAMES[section], scene: makeScene(content) }
}

export function alertExportItem(alert: WeatherAlert): ExportItem {
  return { fileName: alertExportFileName(alert.event), scene: makeScene({ kind: 'alert', alert }) }
}

/** Every graphic in the newscast package, in rundown order, plus the top-priority alert if any. */
export function allExportItems(): ExportItem[] {
  const items = EXPORT_SECTIONS.map(exportItemFor).filter((item): item is ExportItem => item !== null)
  // Alerts are sorted with the highest-priority (location-affecting) alert first.
  const topAlert = useWeather.getState().alerts[0]
  if (topAlert) items.push(alertExportItem(topAlert))
  return items
}
