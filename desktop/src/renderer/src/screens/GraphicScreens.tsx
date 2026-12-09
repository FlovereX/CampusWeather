import { CloudSun, Download, RefreshCw, ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatMediumTime } from '../../../shared/formatting'
import {
  affectsLabel,
  DISPLAY_NAMES,
  RADAR_COVERAGES,
  RADAR_FRESHNESS_LABELS,
  type DayForecastItem,
  type WeatherAlert
} from '../../../shared/models'
import { cur, resetAllOverrides, resetOverride } from '../../../shared/overridable'
import { GraphicPreview, OverrideField, OverridePanel, Panel, Segmented, StatusPill, Toggle, useConfirmation } from '../components/ui'
import {
  AlertGraphic,
  CurrentConditionsGraphic,
  HourlyForecastGraphic,
  RadarGraphic,
  SevenDayForecastGraphic,
  TodayForecastGraphic
} from '../graphics/Graphics'
import { radarFreshness, useRadar } from '../store/radar'
import { alertExportItem, exportItemFor } from '../store/scenes'
import { graphicSettings, useSettings } from '../store/settings'
import { useWeather } from '../store/weather'

const EXPORTED_ONE = 'Exported 1920×1080 PNG'

export function CurrentConditionsScreen(): ReactNode {
  const settings = graphicSettings(useSettings(), 'export')
  const { current, today, icons, setCurrent } = useWeather()
  return (
    <div className="stack-24">
      <GraphicPreview>
        <CurrentConditionsGraphic
          data={current}
          todayHigh={cur(today.high)}
          tonightLow={cur(today.low)}
          isNight={today.isNight}
          settings={settings}
          icons={icons}
        />
      </GraphicPreview>

      <OverridePanel title="Manual Overrides" onReset={() => setCurrent(resetAllOverrides)}>
        <OverrideField title="Temperature" value={current.temperature} onChange={(v) => setCurrent((c) => ({ ...c, temperature: v }))} />
        <OverrideField title="Condition" value={current.condition} onChange={(v) => setCurrent((c) => ({ ...c, condition: v }))} />
        <OverrideField title="Feels Like" value={current.feelsLike} onChange={(v) => setCurrent((c) => ({ ...c, feelsLike: v }))} />
        <OverrideField title="Wind" value={current.wind} onChange={(v) => setCurrent((c) => ({ ...c, wind: v }))} />
        <OverrideField title="Humidity" value={current.humidity} onChange={(v) => setCurrent((c) => ({ ...c, humidity: v }))} />
        <OverrideField title="Chance of Rain" value={current.chanceOfRain} onChange={(v) => setCurrent((c) => ({ ...c, chanceOfRain: v }))} />
      </OverridePanel>
    </div>
  )
}

export function TodayForecastScreen(): ReactNode {
  const settings = graphicSettings(useSettings(), 'export')
  const { today, icons, setToday } = useWeather()
  return (
    <div className="stack-24">
      <GraphicPreview>
        <TodayForecastGraphic data={today} settings={settings} icons={icons} />
      </GraphicPreview>

      <OverridePanel title="Manual Overrides" onReset={() => setToday(resetAllOverrides)}>
        <OverrideField
          title={today.isNight ? "Tomorrow's High" : 'High'}
          value={today.high}
          onChange={(v) => setToday((t) => ({ ...t, high: v }))}
        />
        <OverrideField title="Low" value={today.low} onChange={(v) => setToday((t) => ({ ...t, low: v }))} />
        <OverrideField title="Condition" value={today.condition} onChange={(v) => setToday((t) => ({ ...t, condition: v }))} />
        <OverrideField title="Chance of Rain" value={today.precipChance} onChange={(v) => setToday((t) => ({ ...t, precipChance: v }))} />
        <OverrideField title="Wind" value={today.wind} onChange={(v) => setToday((t) => ({ ...t, wind: v }))} />
        <OverrideField title="Summary" value={today.summary} onChange={(v) => setToday((t) => ({ ...t, summary: v }))} />
      </OverridePanel>
    </div>
  )
}

export function HourlyForecastScreen(): ReactNode {
  const settings = graphicSettings(useSettings(), 'export')
  const { hourly, icons } = useWeather()
  return (
    <div className="stack-24">
      <GraphicPreview>
        <HourlyForecastGraphic items={hourly} settings={settings} icons={icons} />
      </GraphicPreview>
      {hourly.length === 0 && <p className="secondary">No hourly forecast data yet. Refresh weather to load it.</p>}
    </div>
  )
}

export function SevenDayForecastScreen(): ReactNode {
  const settings = graphicSettings(useSettings(), 'export')
  const { sevenDay, icons, setDay } = useWeather()
  const resetDay = (day: DayForecastItem): DayForecastItem => ({
    ...day,
    high: resetOverride(day.high),
    low: resetOverride(day.low),
    shortDescription: resetOverride(day.shortDescription)
  })
  return (
    <div className="stack-24">
      <GraphicPreview>
        <SevenDayForecastGraphic items={sevenDay} settings={settings} icons={icons} />
      </GraphicPreview>

      <OverridePanel title="Manual Overrides" onReset={() => sevenDay.forEach((day) => setDay(day.id, resetDay))}>
        {sevenDay.map((day) => (
          <div key={day.id} className="day-override-row">
            <span className="day-name">{day.dayName}</span>
            <OverrideField title="High" value={day.high} onChange={(v) => setDay(day.id, (d) => ({ ...d, high: v }))} />
            <OverrideField title="Low" value={day.low} onChange={(v) => setDay(day.id, (d) => ({ ...d, low: v }))} />
            <OverrideField
              title="Condition"
              value={day.shortDescription}
              onChange={(v) => setDay(day.id, (d) => ({ ...d, shortDescription: v }))}
            />
          </div>
        ))}
      </OverridePanel>
    </div>
  )
}

export function RadarScreen(): ReactNode {
  const settings = useSettings()
  const radar = useRadar()
  const [confirmation, showConfirmation] = useConfirmation()
  const freshness = radarFreshness(radar.composite)

  const changeCoverage = (radarCoverage: typeof settings.radarCoverage): void => {
    settings.update({ radarCoverage })
    void radar.refreshRadar(true)
  }

  const exportRadar = async (): Promise<void> => {
    const item = exportItemFor('radar')
    if (item && (await window.csw.exporter.single(item))) showConfirmation(EXPORTED_ONE)
  }

  const timestampText = radar.composite
    ? `Radar frame: ${radar.composite.frameTime != null ? formatMediumTime(radar.composite.frameTime) : 'unavailable'} • Fetched: ${formatMediumTime(radar.composite.fetchedAt)}`
    : 'Not yet fetched'

  return (
    <div className="stack-24">
      <GraphicPreview>
        <RadarGraphic
          composite={radar.composite}
          isShowingCachedComposite={radar.isShowingCachedComposite}
          settings={graphicSettings(settings, 'export')}
        />
      </GraphicPreview>

      <Panel className="stack-16">
        <div className="row wrap gap-16">
          <StatusPill status={radar.status} />
          <span className="caption secondary">{timestampText}</span>
          {radar.isShowingCachedComposite && <span className="caption strong warn">Cached</span>}
          {freshness !== 'unknown' && (
            <span className={`caption strong freshness-${freshness}`}>{RADAR_FRESHNESS_LABELS[freshness]}</span>
          )}
          <span className="grow" />
          <button
            type="button"
            className="btn"
            disabled={radar.status.kind === 'loading'}
            onClick={() => void radar.refreshRadar(true)}
          >
            <RefreshCw size={15} /> Refresh Radar
          </button>
          <button type="button" className="btn" disabled={!radar.composite} onClick={() => void exportRadar()}>
            <Download size={15} /> Export Radar Graphic
          </button>
          {confirmation && <span className="caption strong ok">{confirmation}</span>}
        </div>

        <hr />

        <div className="row gap-12">
          <span className="secondary">Coverage</span>
          <Segmented
            ariaLabel="Coverage"
            value={settings.radarCoverage}
            options={RADAR_COVERAGES}
            labels={DISPLAY_NAMES.coverage}
            onChange={changeCoverage}
          />
        </div>
        <Toggle
          label="Show Location Marker"
          checked={settings.radarShowLocationMarker}
          onChange={(radarShowLocationMarker) => settings.update({ radarShowLocationMarker })}
        />
      </Panel>
    </div>
  )
}

function severityClass(severity: string): string {
  const value = severity.toLowerCase()
  return ['extreme', 'severe', 'moderate'].includes(value) ? value : 'other'
}

function AlertCard({ alert }: { alert: WeatherAlert }): ReactNode {
  const settings = graphicSettings(useSettings(), 'export')
  const setAlert = useWeather((state) => state.setAlert)
  const [confirmation, showConfirmation] = useConfirmation()

  const setField = (field: keyof WeatherAlert['content']) => (value: WeatherAlert['content'][typeof field]) =>
    setAlert(alert.id, (a) => ({ ...a, content: { ...a.content, [field]: value } }))
  // Pins the condensed NWS wording so a later refresh can't replace it.
  const pinAutomatic = (field: 'whatToExpect' | 'whatToDo') => () =>
    setField(field)({ automatic: alert.content[field].automatic, manualOverride: alert.content[field].automatic })

  const exportAlert = async (): Promise<void> => {
    if (await window.csw.exporter.single(alertExportItem(alert))) showConfirmation(EXPORTED_ONE)
  }

  return (
    <Panel className="stack-12">
      <div className="row gap-8">
        <h3>{alert.event}</h3>
        {alert.relevance !== 'unknown' && (
          <span className={`chip ${alert.relevance === 'affectsLocation' ? 'accent' : 'muted'}`}>
            {alert.relevance === 'affectsLocation' ? affectsLabel(settings.mapLabel) : 'NEARBY ALERT'}
          </span>
        )}
        <span className="grow" />
        <span className={`chip severity-${severityClass(alert.severity)}`}>{alert.severity}</span>
      </div>

      <p className="caption secondary">
        Until {cur(alert.content.untilText)} · {alert.rawAreaDesc}
      </p>

      <GraphicPreview maxWidth={480}>
        <AlertGraphic alert={alert} settings={settings} />
      </GraphicPreview>

      <OverridePanel
        title="Manual Overrides"
        onReset={() => setAlert(alert.id, (a) => ({ ...a, content: resetAllOverrides(a.content) }))}
      >
        <OverrideField title="Title" value={alert.content.title} onChange={setField('title')} />
        <OverrideField title="Until" value={alert.content.untilText} onChange={setField('untilText')} />
        <OverrideField
          title="What to Expect"
          value={alert.content.whatToExpect}
          onChange={setField('whatToExpect')}
          onUseShortVersion={pinAutomatic('whatToExpect')}
        />
        <OverrideField
          title="What to Do"
          value={alert.content.whatToDo}
          onChange={setField('whatToDo')}
          onUseShortVersion={pinAutomatic('whatToDo')}
        />
        <OverrideField title="Affected Areas" value={alert.content.affectedAreas} onChange={setField('affectedAreas')} />
      </OverridePanel>

      <div className="row gap-12">
        <button type="button" className="btn" onClick={() => void exportAlert()}>
          <Download size={15} /> Export Alert Graphic
        </button>
        {confirmation && <span className="caption strong ok">{confirmation}</span>}
      </div>
    </Panel>
  )
}

export function AlertsScreen(): ReactNode {
  const alerts = useWeather((state) => state.alerts)
  const schoolName = useSettings((state) => state.schoolName)
  if (alerts.length === 0) {
    return (
      <div className="empty-state">
        <ShieldCheck size={56} className="ok" />
        <p className="title-3">No active weather alerts for {schoolName || 'your location'}.</p>
      </div>
    )
  }
  return (
    <div className="stack-16">
      {alerts.map((alert) => (
        <AlertCard key={alert.id} alert={alert} />
      ))}
    </div>
  )
}

export function AboutScreen({ version }: { version: string }): ReactNode {
  return (
    <div className="empty-state about">
      <CloudSun size={64} className="tint" />
      <h1>Campus Weather</h1>
      <p className="title-3 secondary">Version {version}</p>
      <div className="secondary">
        <p>Broadcast weather graphics for college newscasts</p>
        <p>Originally built for Chattanooga State Community College</p>
      </div>
      <div className="secondary">
        <p>
          Developed by FlovereX ·{' '}
          <a href="https://floverex.dev" target="_blank" rel="noreferrer">
            floverex.dev
          </a>
        </p>
        <p>Free software under the GNU General Public License, version 3 or later (GPL-3.0-or-later)</p>
      </div>
    </div>
  )
}
