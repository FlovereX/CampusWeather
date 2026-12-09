import { CircleCheck, Circle, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import {
  BUILT_IN_FONTS,
  CHROMA_KEY_NAMES,
  CHROMA_KEYS,
  cleanFontName,
  DEFAULT_GRAPHIC_FONT,
  DISPLAY_NAMES,
  PRESENTER_POSITIONS,
  SAFE_AREAS,
  STANDBY_STYLES,
  TRANSITION_DURATIONS,
  TRANSITION_STYLES,
  type GraphicTransitionStyle
} from '../../../shared/models'
import { Modal, NumberField, Segmented, Toggle } from '../components/ui'
import { placeOutputWindow } from '../store/coordination'
import { useOutput } from '../store/live'
import { useRadar } from '../store/radar'
import { useSettings, useSetupFlow } from '../store/settings'
import { useWeather } from '../store/weather'
import { useDisplays } from './LiveControlScreen'

function Group({ title, children }: { title?: string; children: ReactNode }): ReactNode {
  return (
    <section className="form-group">
      {title && <h3>{title}</h3>}
      <div className="form-rows">{children}</div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <label className="form-row">
      <span>{label}</span>
      {children}
    </label>
  )
}

interface LocalFontAccess {
  queryLocalFonts?: () => Promise<{ family: string }[]>
}

/** Font families installed on this computer; null while unknown or if the system won't list them. */
function useInstalledFonts(): string[] | null {
  const [fonts, setFonts] = useState<string[] | null>(null)
  useEffect(() => {
    let cancelled = false
    const access = window as unknown as LocalFontAccess
    access.queryLocalFonts?.().then(
      (list) => {
        if (cancelled) return
        const families = [...new Set(list.map((font) => font.family))]
        // Hidden system faces (names starting with ".") aren't meant to be chosen.
        setFonts(families.filter((family) => !family.startsWith('.')).sort((a, b) => a.localeCompare(b)))
      },
      () => undefined
    )
    return () => {
      cancelled = true
    }
  }, [])
  return fonts
}

export function SettingsScreen(): ReactNode {
  const settings = useSettings()
  const displays = useDisplays()
  const isOutputOpen = useOutput((state) => state.outputWindow !== null)
  const installedFonts = useInstalledFonts()
  const isBuiltInFont = BUILT_IN_FONTS.some((font) => font.family === settings.graphicFont)

  const [showingAddPresenter, setShowingAddPresenter] = useState(false)
  const [newName, setNewName] = useState('')
  const [newTitle, setNewTitle] = useState('WEATHER')
  const [outputDisplayId, setOutputDisplayId] = useState<number | null>(null)

  useEffect(() => {
    if (!isOutputOpen) {
      setOutputDisplayId(null)
      return
    }
    void window.csw.output.currentDisplayId().then(setOutputDisplayId)
  }, [isOutputOpen, displays])

  const closeAddPresenter = (): void => {
    setShowingAddPresenter(false)
    setNewName('')
    setNewTitle('WEATHER')
  }

  const moveOutput = async (): Promise<void> => {
    await placeOutputWindow()
    setOutputDisplayId(await window.csw.output.currentDisplayId())
  }

  const applyAndRefresh = async (): Promise<void> => {
    await useWeather.getState().refresh()
    await useRadar.getState().refreshRadar(true)
  }

  const outputScreenName = !isOutputOpen || outputDisplayId === null
    ? 'Not open'
    : (displays.find((display) => display.id === outputDisplayId)?.name ?? 'Unknown')

  return (
    <div className="settings-form">
      <Group title="Location">
        <Row label="School Name">
          <input type="text" value={settings.schoolName} onChange={(e) => settings.update({ schoolName: e.target.value })} />
        </Row>
        <Row label="Location Line on Graphics">
          <input type="text" value={settings.locationName} onChange={(e) => settings.update({ locationName: e.target.value })} />
        </Row>
        <Row label="Latitude">
          <NumberField value={settings.latitude} onChange={(latitude) => settings.update({ latitude })} />
        </Row>
        <Row label="Longitude">
          <NumberField value={settings.longitude} onChange={(longitude) => settings.update({ longitude })} />
        </Row>
      </Group>

      <Group title="Broadcast Branding">
        <Row label="Show Name on Graphics">
          <input
            type="text"
            value={settings.schoolDisplayName}
            onChange={(e) => settings.update({ schoolDisplayName: e.target.value })}
          />
        </Row>
        <Row label="Radar Map Label">
          <input type="text" value={settings.mapLabel} onChange={(e) => settings.update({ mapLabel: e.target.value })} />
        </Row>
        <Row label="Graphics Font">
          <select value={settings.graphicFont} onChange={(e) => settings.update({ graphicFont: e.target.value })}>
            <optgroup label="Built in">
              {BUILT_IN_FONTS.map((font) => (
                <option key={font.family} value={font.family}>
                  {font.label}
                </option>
              ))}
            </optgroup>
            {!isBuiltInFont && !installedFonts?.includes(settings.graphicFont) && (
              <option value={settings.graphicFont}>{settings.graphicFont}</option>
            )}
            {installedFonts && installedFonts.length > 0 && (
              <optgroup label="Installed on this computer">
                {installedFonts.map((family) => (
                  <option key={family} value={family}>
                    {family}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </Row>
        {installedFonts === null && (
          <Row label="Or an installed font, by name">
            <input
              type="text"
              placeholder="e.g. Gotham"
              value={isBuiltInFont ? '' : settings.graphicFont}
              onChange={(e) => settings.update({ graphicFont: cleanFontName(e.target.value) || DEFAULT_GRAPHIC_FONT })}
            />
          </Row>
        )}
        {!isBuiltInFont && (
          <div className="form-row caption secondary">
            Installed fonts only appear on computers that have them. Elsewhere the graphics fall back to Nunito.
          </div>
        )}
      </Group>

      <Group title="Chroma Key Output">
        <div className="form-row">
          <span>Key Colour Background</span>
          <Segmented
            ariaLabel="Key Colour Background"
            value={settings.chromaKey}
            options={CHROMA_KEYS}
            labels={CHROMA_KEY_NAMES}
            onChange={(chromaKey) => settings.update({ chromaKey })}
          />
        </div>
        <div className="form-row caption secondary">
          {settings.chromaKey === 'off'
            ? 'Off: graphics fill the frame with their own background.'
            : 'Live output shows the weather panels on a solid key colour for your switcher to key over a camera. Standby shows only the key colour. Exported PNGs are unaffected.'}
          {settings.chromaKey === 'green' && ' Radar uses green for light rain, so use Blue or Magenta if you key the radar.'}
        </div>
      </Group>

      <Group title="Developer Attribution">
        <div className="form-row">
          <Toggle
            label="Show “Campus Weather by FlovereX” on live broadcast output"
            checked={settings.showAttributionOnLive}
            onChange={(showAttributionOnLive) => settings.update({ showAttributionOnLive })}
          />
        </div>
        <div className="form-row">
          <Toggle
            label="Show “Campus Weather by FlovereX” on exported graphics"
            checked={settings.showAttributionOnExports}
            onChange={(showAttributionOnExports) => settings.update({ showAttributionOnExports })}
          />
        </div>
      </Group>

      <Group title="Presenter Safe Area">
        <div className="form-row">
          <span>Chroma-Key Safe Side</span>
          <Segmented
            ariaLabel="Chroma-Key Safe Side"
            value={settings.safeArea}
            options={SAFE_AREAS}
            labels={DISPLAY_NAMES.safeArea}
            onChange={(safeArea) => settings.update({ safeArea })}
          />
        </div>
      </Group>

      <Group title="Weather Presenter">
        {settings.presenters.map((presenter) => {
          const isSelected = settings.selectedPresenterID === presenter.id
          return (
            <div key={presenter.id} className="form-row">
              <button
                type="button"
                className="presenter-choice"
                aria-pressed={isSelected}
                onClick={() => settings.update({ selectedPresenterID: presenter.id })}
              >
                {isSelected ? <CircleCheck size={18} className="tint" /> : <Circle size={18} className="secondary" />}
                <span>
                  <span className="name">{presenter.name}</span>
                  <span className="caption secondary">{presenter.title}</span>
                </span>
              </button>
              <button
                type="button"
                className="btn icon"
                aria-label={`Remove ${presenter.name}`}
                onClick={() => settings.removePresenter(presenter.id)}
              >
                <Trash2 size={15} />
              </button>
            </div>
          )
        })}
        <div className="form-row">
          <button type="button" className="btn" onClick={() => setShowingAddPresenter(true)}>
            Add Presenter...
          </button>
        </div>
        <div className="form-row">
          <span>Presenter Position</span>
          <Segmented
            ariaLabel="Presenter Position"
            value={settings.presenterPosition}
            options={PRESENTER_POSITIONS}
            labels={DISPLAY_NAMES.position}
            onChange={(presenterPosition) => settings.update({ presenterPosition })}
          />
        </div>
        <div className="form-row">
          <Toggle
            label="Include Presenter ID in exported graphics"
            checked={settings.includePresenterIDInExports}
            onChange={(includePresenterIDInExports) => settings.update({ includePresenterIDInExports })}
          />
        </div>
      </Group>

      <Group title="Broadcast Output">
        <Row label="Broadcast Display">
          <select
            value={settings.broadcastDisplayID}
            onChange={(e) => settings.update({ broadcastDisplayID: Number(e.target.value) })}
          >
            <option value={0}>Main Display</option>
            {displays.map((display) => (
              <option key={display.id} value={display.id}>
                {display.name}
              </option>
            ))}
            {settings.broadcastDisplayID !== 0 && !displays.some((d) => d.id === settings.broadcastDisplayID) && (
              <option value={settings.broadcastDisplayID}>Unavailable display</option>
            )}
          </select>
        </Row>
        <div className="form-row">
          <span>Standby Output</span>
          <Segmented
            ariaLabel="Standby Output"
            value={settings.standbyOutputStyle}
            options={STANDBY_STYLES}
            labels={DISPLAY_NAMES.standby}
            onChange={(standbyOutputStyle) => settings.update({ standbyOutputStyle })}
          />
        </div>
        <Row label="Graphic Transition">
          <select
            value={settings.graphicTransition}
            onChange={(e) => settings.update({ graphicTransition: e.target.value as GraphicTransitionStyle })}
          >
            {TRANSITION_STYLES.map((style) => (
              <option key={style} value={style}>
                {DISPLAY_NAMES.transition[style]}
              </option>
            ))}
          </select>
        </Row>
        <div className="form-row">
          <span>Transition Duration</span>
          <Segmented
            ariaLabel="Transition Duration"
            value={settings.transitionDuration}
            options={TRANSITION_DURATIONS}
            labels={DISPLAY_NAMES.duration}
            onChange={(transitionDuration) => settings.update({ transitionDuration })}
          />
        </div>
      </Group>

      <Group title="Connected Displays">
        {displays.map((display) => {
          const isSelected = settings.broadcastDisplayID === display.id
          return (
            <div key={display.id} className="form-row display-info">
              <div>
                <div className="strong">{display.name}</div>
                <div className="caption secondary">ID: {display.id}</div>
                <div className="caption secondary">
                  {display.width} × {display.height}
                </div>
                <div className={`caption ${isSelected ? 'ok' : 'secondary'}`}>
                  Selected for Broadcast: {isSelected ? 'YES' : 'NO'}
                </div>
              </div>
            </div>
          )
        })}
        <div className="form-row caption secondary">Broadcast Window Screen: {outputScreenName}</div>
        <div className="form-row">
          <button type="button" className="btn" disabled={!isOutputOpen} onClick={() => void moveOutput()}>
            MOVE OUTPUT TO SELECTED DISPLAY
          </button>
        </div>
      </Group>

      <Group>
        <div className="form-row">
          <button type="button" className="btn primary" onClick={() => void applyAndRefresh()}>
            Apply &amp; Refresh Weather
          </button>
          <button type="button" className="btn" onClick={() => useSetupFlow.getState().setOpen(true)}>
            Run Setup Again…
          </button>
        </div>
      </Group>

      {showingAddPresenter && (
        <Modal onClose={closeAddPresenter}>
          <form
            className="stack-16"
            style={{ width: 360 }}
            onSubmit={(event) => {
              event.preventDefault()
              settings.addPresenter(newName, newTitle)
              closeAddPresenter()
            }}
          >
            <h2>Add Presenter</h2>
            <input type="text" placeholder="Presenter Name" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} />
            <input type="text" placeholder="Presenter Title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
            <div className="row gap-8 end">
              <button type="button" className="btn" onClick={closeAddPresenter}>
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={newName.trim() === ''}>
                Save
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
