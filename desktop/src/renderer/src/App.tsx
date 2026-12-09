import { Download, Files, RefreshCw } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { formatMediumTime } from '../../shared/formatting'
import type { UpdateStatus } from '../../shared/updates'
import { StatusPill, useConfirmation } from './components/ui'
import { BroadcastOutputView } from './graphics/Live'
import {
  AboutScreen,
  AlertsScreen,
  CurrentConditionsScreen,
  HourlyForecastScreen,
  RadarScreen,
  SevenDayForecastScreen,
  TodayForecastScreen
} from './screens/GraphicScreens'
import { LiveControlScreen } from './screens/LiveControlScreen'
import { NewAlertBanner } from './screens/NewAlertBanner'
import { NewscastPrepScreen } from './screens/NewscastPrepScreen'
import { SECTIONS, sectionLabel, type Section } from './screens/sections'
import { SettingsScreen } from './screens/SettingsScreen'
import { SetupScreen } from './screens/SetupScreen'
import { startLiveCoordination } from './store/coordination'
import { useOutput } from './store/live'
import { useRadar } from './store/radar'
import { allExportItems, exportItemFor, isExportSection } from './store/scenes'
import { useSettings, useSetupFlow } from './store/settings'
import { useWeather } from './store/weather'

async function refreshWeatherAndRadar(): Promise<void> {
  await useWeather.getState().refresh()
  await useRadar.getState().refreshRadar()
}

function HeaderBar({ section }: { section: Section }): ReactNode {
  const locationName = useSettings((state) => state.locationName)
  const status = useWeather((state) => state.status)
  const lastUpdated = useWeather((state) => state.lastUpdated)
  const hasRadar = useRadar((state) => state.composite !== null)
  const [confirmation, showConfirmation] = useConfirmation()

  const canExportSection = isExportSection(section) && (section !== 'radar' || hasRadar)

  const exportCurrent = async (): Promise<void> => {
    const item = isExportSection(section) ? exportItemFor(section) : null
    if (item && (await window.csw.exporter.single(item))) showConfirmation('Exported 1920×1080 PNG')
  }

  const exportAll = async (): Promise<void> => {
    const count = await window.csw.exporter.all(allExportItems())
    if (count > 0) showConfirmation(`Exported ${count} 1920×1080 PNGs`)
  }

  return (
    <div className="header-bar">
      <div className="titles">
        <h2>{sectionLabel(section)}</h2>
        <div className="secondary">{locationName}</div>
      </div>
      <span className="grow" />
      {confirmation && <span className="caption strong ok">{confirmation}</span>}
      <StatusPill status={status} />
      <span className="caption secondary">
        {lastUpdated === null ? 'Not yet updated' : `Updated ${formatMediumTime(lastUpdated)}`}
      </span>
      <button type="button" className="btn" disabled={status.kind === 'loading'} onClick={() => void refreshWeatherAndRadar()}>
        <RefreshCw size={15} /> Refresh Weather
      </button>
      {canExportSection && (
        <button type="button" className="btn" onClick={() => void exportCurrent()}>
          <Download size={15} /> Export Current Graphic
        </button>
      )}
      <button type="button" className="btn" onClick={() => void exportAll()}>
        <Files size={15} /> Export All Graphics
      </button>
    </div>
  )
}

/** Draws the on-air graphic into the separate Broadcast Output window while it is open. */
function BroadcastOutputPortal(): ReactNode {
  const outputWindow = useOutput((state) => state.outputWindow)
  if (!outputWindow || outputWindow.closed) return null
  return createPortal(<BroadcastOutputView />, outputWindow.document.body)
}

function UpdateNotice(): ReactNode {
  const [status, setStatus] = useState<UpdateStatus>({ kind: 'none' })
  useEffect(() => {
    void window.csw.updates.status().then(setStatus)
    return window.csw.updates.onChanged(setStatus)
  }, [])

  if (status.kind === 'none') return null
  return (
    <div className="update-notice caption">
      {status.kind === 'ready' ? (
        <span>Version {status.version} will install when you close the app.</span>
      ) : (
        <>
          <span>Version {status.version} is available.</span>
          <button type="button" className="btn link" onClick={() => void window.csw.updates.openDownloadPage()}>
            Download
          </button>
        </>
      )}
    </div>
  )
}

let didStart = false

function MainApp(): ReactNode {
  const [section, setSection] = useState<Section>('newscastPrep')
  const [version, setVersion] = useState('1.0.0')
  const alertCount = useWeather((state) => state.alerts.length)

  useEffect(() => {
    void window.csw.app.version().then(setVersion)
    if (didStart) return
    didStart = true
    startLiveCoordination()
    void useRadar
      .getState()
      .loadCachedComposite()
      .then(refreshWeatherAndRadar)
  }, [])

  const showsHeader = section !== 'newscastPrep' && section !== 'live' && section !== 'about'

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="app-name">Campus Weather</div>
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={`nav-item ${section === id ? 'selected' : ''}`}
            aria-current={section === id ? 'page' : undefined}
            onClick={() => setSection(id)}
          >
            <Icon size={17} />
            <span>{label}</span>
            {id === 'alerts' && alertCount > 0 && <span className="badge">{alertCount}</span>}
          </button>
        ))}
        <span className="grow" />
        <UpdateNotice />
      </nav>

      <main className="detail">
        {showsHeader && <HeaderBar section={section} />}
        <NewAlertBanner />
        <div className="detail-scroll">
          <div className="detail-content">
            {section === 'newscastPrep' && <NewscastPrepScreen onNavigate={setSection} />}
            {section === 'live' && <LiveControlScreen />}
            {section === 'current' && <CurrentConditionsScreen />}
            {section === 'today' && <TodayForecastScreen />}
            {section === 'hourly' && <HourlyForecastScreen />}
            {section === 'sevenDay' && <SevenDayForecastScreen />}
            {section === 'radar' && <RadarScreen />}
            {section === 'alerts' && <AlertsScreen />}
            {section === 'settings' && <SettingsScreen />}
            {section === 'about' && <AboutScreen version={version} />}
          </div>
        </div>
      </main>

      <BroadcastOutputPortal />
    </div>
  )
}

export function App(): ReactNode {
  const setupComplete = useSettings((state) => state.setupComplete)
  const isSetupOpen = useSetupFlow((state) => state.isOpen)
  const closeSetup = (): void => useSetupFlow.getState().setOpen(false)

  // Nothing loads until setup has said which school this is.
  if (!setupComplete) return <SetupScreen />

  return (
    <>
      <MainApp />
      {isSetupOpen && (
        <div className="setup-overlay">
          <SetupScreen
            onCancel={closeSetup}
            onFinished={() => {
              closeSetup()
              void useWeather
                .getState()
                .refresh()
                .then(() => useRadar.getState().refreshRadar(true))
            }}
          />
        </div>
      )}
    </>
  )
}
