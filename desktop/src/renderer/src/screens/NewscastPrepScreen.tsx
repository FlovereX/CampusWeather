import { CircleCheck, ClockAlert, LoaderCircle, OctagonX } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { formatShortTime } from '../../../shared/formatting'
import type { PackageResult } from '../../../shared/ipc'
import { Panel } from '../components/ui'
import { radarFreshness, useRadar } from '../store/radar'
import { allExportItems } from '../store/scenes'
import { useSettings } from '../store/settings'
import { useWeather } from '../store/weather'
import type { Section } from './sections'

const WEATHER_STALE_MS = 15 * 60 * 1000

type CardState = 'ready' | 'refreshing' | 'outdated' | 'error'

const CARD_LABELS: Record<CardState, string> = {
  ready: 'Ready',
  refreshing: 'Refreshing',
  outdated: 'Outdated',
  error: 'Error'
}

const CARD_ICONS = { ready: CircleCheck, refreshing: LoaderCircle, outdated: ClockAlert, error: OctagonX }

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function StatusCard({
  title,
  state,
  statusText,
  detail,
  onPreview,
  onRefresh
}: {
  title: string
  state: CardState
  statusText: string
  detail: string
  onPreview(): void
  onRefresh(): void
}): ReactNode {
  const Icon = CARD_ICONS[state]
  return (
    <Panel className="stack-8">
      <div className="row between">
        <h3>{title}</h3>
        <Icon size={18} className={`card-${state}`} />
      </div>
      <div className={`strong card-${state}`}>{statusText}</div>
      <div className="caption secondary">{detail}</div>
      <div className="row gap-8">
        <button type="button" className="btn" onClick={onPreview}>
          Preview
        </button>
        <button type="button" className="btn" onClick={onRefresh}>
          Refresh
        </button>
      </div>
    </Panel>
  )
}

/** Re-renders periodically so "N minutes old" and freshness states stay honest while idle. */
function useNow(intervalMs: number): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

export function NewscastPrepScreen({ onNavigate }: { onNavigate(section: Section): void }): ReactNode {
  const weather = useWeather()
  const radar = useRadar()
  const now = useNow(30_000)
  const showName = useSettings((state) => state.schoolDisplayName)

  const [isRefreshingAll, setRefreshingAll] = useState(false)
  const [progressMessage, setProgressMessage] = useState<string | null>(null)
  const [packageResult, setPackageResult] = useState<PackageResult | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  /** Refreshes weather and radar concurrently, keeping whichever succeeds even if the other fails. */
  const refreshEverything = async (): Promise<void> => {
    if (isRefreshingAll) return
    setRefreshingAll(true)
    try {
      setProgressMessage('Refreshing weather...')
      const weatherTask = weather.refresh()
      await sleep(300)
      setProgressMessage('Refreshing radar...')
      const radarTask = radar.refreshRadar(true)
      await sleep(300)
      setProgressMessage('Checking alerts...')
      await Promise.all([weatherTask, radarTask])
      setProgressMessage('Weather package ready')
      await sleep(2000)
      setProgressMessage(null)
    } finally {
      setRefreshingAll(false)
    }
  }

  const exportPackage = async (): Promise<void> => {
    setExportError(null)
    const result = await window.csw.exporter.newscastPackage(allExportItems())
    if (result) {
      setPackageResult(result)
    } else {
      setExportError('Export was cancelled, or no graphics could be written.')
    }
  }

  const refreshWeather = (): void => void weather.refresh()

  // Card state helpers
  const weatherAge = weather.lastUpdated === null ? null : now - weather.lastUpdated
  let weatherState: CardState = 'ready'
  if (weather.status.kind === 'loading') weatherState = 'refreshing'
  else if (weatherAge === null) weatherState = 'error'
  else if (weatherAge > WEATHER_STALE_MS) weatherState = 'outdated'
  else if (weather.status.kind === 'error') weatherState = 'error'

  const freshness = radarFreshness(radar.composite, now)
  let radarState: CardState = 'outdated'
  if (radar.status.kind === 'loading') radarState = 'refreshing'
  else if (!radar.composite) radarState = 'error'
  else if (freshness === 'current' || freshness === 'recent') radarState = 'ready'

  let alertsState: CardState = 'ready'
  if (weather.status.kind === 'loading') alertsState = 'refreshing'
  else if (weather.lastUpdated === null) alertsState = 'error'

  const alertCount = weather.alerts.length
  const lastUpdatedText =
    weather.lastUpdated === null ? 'Not yet updated' : `Updated ${formatShortTime(weather.lastUpdated)}`
  const frameTime = radar.composite?.frameTime ?? null

  // Pre-show checklist
  const checks: { symbol: string; text: string }[] = []
  if (weatherAge !== null) {
    checks.push(
      weatherAge <= WEATHER_STALE_MS
        ? { symbol: '✅', text: 'Current weather data is fresh' }
        : { symbol: '⚠️', text: `Current weather data is ${Math.floor(weatherAge / 60_000)} minutes old` }
    )
    checks.push({ symbol: '✅', text: 'Forecast loaded' })
  } else {
    checks.push({ symbol: '❌', text: 'Current weather has not loaded' })
    checks.push({ symbol: '❌', text: 'Forecast not loaded' })
  }
  checks.push(
    weather.hourly.length > 0
      ? { symbol: '✅', text: 'Hourly forecast loaded' }
      : { symbol: '❌', text: 'Hourly forecast not loaded' }
  )
  if (frameTime !== null) {
    checks.push({ symbol: '✅', text: `Radar frame: ${formatShortTime(frameTime)}` })
    if (freshness === 'outdated') {
      checks.push({ symbol: '⚠️', text: `Radar is ${Math.floor((now - frameTime) / 60_000)} minutes old` })
    } else {
      checks.push({ symbol: '✅', text: 'Radar is current' })
    }
  } else {
    checks.push({ symbol: '❌', text: 'Radar time unavailable' })
  }
  // Alerts are fetched as part of the same weather refresh, so a successful weather load
  // implies alerts were checked too.
  if (weather.lastUpdated !== null) {
    checks.push({
      symbol: '✅',
      text: alertCount === 0 ? 'No active weather alerts' : `${alertCount} active weather alert${alertCount === 1 ? '' : 's'}`
    })
  } else {
    checks.push({ symbol: '❌', text: 'Alerts not checked' })
  }
  checks.push(
    weather.hourly.length > 0 && weather.sevenDay.length > 0 && radar.composite
      ? { symbol: '✅', text: 'All required graphics can render' }
      : { symbol: '⚠️', text: 'Some graphics are missing data' }
  )

  return (
    <div className="stack-28">
      <header>
        <h1>{showName}</h1>
        <p className="eyebrow">WEATHER PREP</p>
      </header>

      <div className="stack-8">
        <button type="button" className="btn primary huge" disabled={isRefreshingAll} onClick={() => void refreshEverything()}>
          {isRefreshingAll && <LoaderCircle size={18} className="spin" />}
          REFRESH EVERYTHING
        </button>
        {progressMessage && <p className="strong secondary">{progressMessage}</p>}
      </div>

      <div className="grid-3">
        <StatusCard
          title="Current Conditions"
          state={weatherState}
          statusText={CARD_LABELS[weatherState]}
          detail={`Current Conditions • ${lastUpdatedText}`}
          onPreview={() => onNavigate('current')}
          onRefresh={refreshWeather}
        />
        <StatusCard
          title="Today's Forecast"
          state={weatherState}
          statusText={CARD_LABELS[weatherState]}
          detail={`Today's Forecast • ${lastUpdatedText}`}
          onPreview={() => onNavigate('today')}
          onRefresh={refreshWeather}
        />
        <StatusCard
          title="Hourly"
          state={weatherState}
          statusText={CARD_LABELS[weatherState]}
          detail={`${weather.hourly.length} hours • ${lastUpdatedText}`}
          onPreview={() => onNavigate('hourly')}
          onRefresh={refreshWeather}
        />
        <StatusCard
          title="7-Day"
          state={weatherState}
          statusText={CARD_LABELS[weatherState]}
          detail={`${weather.sevenDay.length} days • ${lastUpdatedText}`}
          onPreview={() => onNavigate('sevenDay')}
          onRefresh={refreshWeather}
        />
        <StatusCard
          title="Radar"
          state={radarState}
          statusText={CARD_LABELS[radarState]}
          detail={
            radar.composite
              ? `Radar • Frame ${frameTime !== null ? formatShortTime(frameTime) : 'unavailable'}`
              : 'Radar • No data yet'
          }
          onPreview={() => onNavigate('radar')}
          onRefresh={() => void radar.refreshRadar(true)}
        />
        <StatusCard
          title="Weather Alerts"
          state={alertsState}
          statusText={
            alertsState === 'ready' ? (alertCount === 0 ? 'No Active Alerts' : `${alertCount} Active`) : CARD_LABELS[alertsState]
          }
          detail={alertCount === 0 ? 'Alerts • No Active Alerts' : `Alerts • ${alertCount} Active`}
          onPreview={() => onNavigate('alerts')}
          onRefresh={refreshWeather}
        />
      </div>

      <section className="stack-8">
        <h3 className="tracked">PRE-SHOW CHECK</h3>
        <Panel className="stack-8">
          {checks.map((check) => (
            <div key={check.text} className="row gap-8 top">
              <span>{check.symbol}</span>
              <span>{check.text}</span>
            </div>
          ))}
        </Panel>
      </section>

      <section className="stack-12">
        <button type="button" className="btn primary huge" onClick={() => void exportPackage()}>
          EXPORT NEWSCAST PACKAGE
        </button>
        {exportError && <p className="caption bad">{exportError}</p>}
        {packageResult && (
          <Panel className="stack-8">
            <h3 className="ok">NEWSCAST PACKAGE READY</h3>
            <p className="caption secondary selectable">{packageResult.folder}</p>
            <div className="caption">
              {packageResult.fileNames.map((name) => (
                <div key={name}>• {name}</div>
              ))}
            </div>
            <div>
              <button type="button" className="btn" onClick={() => void window.csw.exporter.openLastPackageFolder()}>
                Open Folder
              </button>
            </div>
          </Panel>
        )}
      </section>
    </div>
  )
}
