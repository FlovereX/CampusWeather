import { Search, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { SchoolMatch } from '../../../shared/geocode'
import { DISPLAY_NAMES, SAFE_AREAS, type Presenter, type PresenterSafeArea } from '../../../shared/models'
import { GraphicPreview, NumberField, Segmented } from '../components/ui'
import { StandbyGraphic } from '../graphics/Graphics'
import { graphicSettings, useSettings } from '../store/settings'
import { useDisplays } from './LiveControlScreen'

const STEPS = ['School', 'Graphics', 'Broadcast display', 'Presenters']

interface Draft {
  schoolName: string
  locationName: string
  latitude: number
  longitude: number
  schoolDisplayName: string
  mapLabel: string
  safeArea: PresenterSafeArea
  broadcastDisplayID: number
  presenters: Presenter[]
}

function isValidLocation(draft: Draft): boolean {
  return Math.abs(draft.latitude) <= 90 && Math.abs(draft.longitude) <= 180
}

/**
 * First-run setup: which school this is, how its graphics are branded, where the broadcast
 * output goes, and who presents. Nothing is saved until Finish, and everything it sets stays
 * editable in Settings.
 */
export function SetupScreen({ onFinished, onCancel }: { onFinished?: () => void; onCancel?: () => void }): ReactNode {
  const settings = useSettings()
  const displays = useDisplays()
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<Draft>({
    schoolName: settings.schoolName,
    locationName: settings.locationName,
    latitude: settings.latitude,
    longitude: settings.longitude,
    schoolDisplayName: settings.schoolDisplayName,
    mapLabel: settings.mapLabel,
    safeArea: settings.safeArea,
    broadcastDisplayID: settings.broadcastDisplayID,
    presenters: settings.presenters
  })
  const patch = (changes: Partial<Draft>): void => setDraft((current) => ({ ...current, ...changes }))

  const [query, setQuery] = useState('')
  const [isSearching, setSearching] = useState(false)
  const [matches, setMatches] = useState<SchoolMatch[] | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [newTitle, setNewTitle] = useState('WEATHER')

  const search = async (): Promise<void> => {
    if (!query.trim() || isSearching) return
    setSearching(true)
    setSearchError(null)
    const result = await window.csw.geocode.search(query).catch(() => null)
    setSearching(false)
    if (result?.ok) {
      setMatches(result.value)
    } else {
      setMatches(null)
      setSearchError(result?.error ?? 'School search is unavailable right now. You can enter the details by hand below.')
    }
  }

  const choose = (match: SchoolMatch): void => {
    // Keep a show name the user already typed; otherwise start from the school's name.
    const showNameIsAuto = draft.schoolDisplayName === '' || draft.schoolDisplayName === draft.schoolName.toUpperCase()
    patch({
      schoolName: match.name,
      locationName: match.locationLabel,
      latitude: match.latitude,
      longitude: match.longitude,
      ...(showNameIsAuto ? { schoolDisplayName: match.name.toUpperCase() } : {})
    })
  }

  const addPresenter = (): void => {
    const name = newName.trim()
    if (!name) return
    patch({ presenters: [...draft.presenters, { id: crypto.randomUUID(), name, title: newTitle.trim() || 'WEATHER' }] })
    setNewName('')
    setNewTitle('WEATHER')
  }

  const finish = (): void => {
    const keepsSelection = draft.presenters.some((presenter) => presenter.id === settings.selectedPresenterID)
    settings.update({
      ...draft,
      schoolName: draft.schoolName.trim(),
      locationName: draft.locationName.trim() || draft.schoolName.trim(),
      schoolDisplayName: draft.schoolDisplayName.trim() || draft.schoolName.trim().toUpperCase(),
      mapLabel: draft.mapLabel.trim(),
      selectedPresenterID: keepsSelection ? settings.selectedPresenterID : (draft.presenters[0]?.id ?? null),
      setupComplete: true
    })
    onFinished?.()
  }

  const canContinue = step !== 0 || (draft.schoolName.trim() !== '' && isValidLocation(draft))
  const isLastStep = step === STEPS.length - 1

  return (
    <div className="setup">
      <div className="setup-card">
        <header className="stack-8">
          <h1>Set up Campus Weather</h1>
          <p className="secondary">
            Step {step + 1} of {STEPS.length}: {STEPS[step]}
          </p>
        </header>

        {step === 0 && (
          <div className="stack-16">
            <form
              className="row gap-8"
              onSubmit={(event) => {
                event.preventDefault()
                void search()
              }}
            >
              <input
                type="text"
                className="grow"
                placeholder="Search for your school by name"
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <button type="submit" className="btn primary" disabled={!query.trim() || isSearching}>
                <Search size={15} /> {isSearching ? 'Searching…' : 'Search'}
              </button>
            </form>
            {searchError && <p className="caption warn">{searchError}</p>}
            {matches?.length === 0 && (
              <p className="caption secondary">No matches. Try a different spelling, or enter the details by hand below.</p>
            )}
            {matches && matches.length > 0 && (
              <div className="setup-results">
                {matches.map((match) => (
                  <button
                    key={`${match.latitude},${match.longitude},${match.name}`}
                    type="button"
                    className={`setup-result ${match.latitude === draft.latitude && match.longitude === draft.longitude ? 'selected' : ''}`}
                    onClick={() => choose(match)}
                  >
                    <span className="strong">{match.name}</span>
                    <span className="caption secondary">{match.detail}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="form-rows">
              <label className="form-row">
                <span>School name</span>
                <input type="text" value={draft.schoolName} onChange={(e) => patch({ schoolName: e.target.value })} />
              </label>
              <label className="form-row">
                <span>Location line on graphics</span>
                <input type="text" value={draft.locationName} onChange={(e) => patch({ locationName: e.target.value })} />
              </label>
              <label className="form-row">
                <span>Latitude</span>
                <NumberField value={draft.latitude} onChange={(latitude) => patch({ latitude })} />
              </label>
              <label className="form-row">
                <span>Longitude</span>
                <NumberField value={draft.longitude} onChange={(longitude) => patch({ longitude })} />
              </label>
            </div>
            <p className="caption secondary">
              Forecasts and radar come from the U.S. National Weather Service, so the location must be in the United
              States. School search uses OpenStreetMap.
            </p>
          </div>
        )}

        {step === 1 && (
          <div className="stack-16">
            <div className="form-rows">
              <label className="form-row">
                <span>Show name on graphics</span>
                <input
                  type="text"
                  autoFocus
                  value={draft.schoolDisplayName}
                  onChange={(e) => patch({ schoolDisplayName: e.target.value })}
                />
              </label>
              <label className="form-row">
                <span>Short label on the radar map</span>
                <input type="text" value={draft.mapLabel} onChange={(e) => patch({ mapLabel: e.target.value })} />
              </label>
              <div className="form-row">
                <span>Keep clear for a keyed presenter</span>
                <Segmented
                  ariaLabel="Chroma-Key Safe Side"
                  value={draft.safeArea}
                  options={SAFE_AREAS}
                  labels={DISPLAY_NAMES.safeArea}
                  onChange={(safeArea) => patch({ safeArea })}
                />
              </div>
            </div>
            <GraphicPreview maxWidth={480}>
              <StandbyGraphic
                settings={{
                  ...graphicSettings(settings, 'live'),
                  schoolDisplayName: draft.schoolDisplayName,
                  standbyOutputStyle: 'branded'
                }}
              />
            </GraphicPreview>
          </div>
        )}

        {step === 2 && (
          <div className="stack-16">
            <p className="secondary">
              Choose the display that feeds your switcher. The Broadcast Output window opens there, showing only the
              graphic.
            </p>
            <div className="setup-results">
              {[{ id: 0, name: 'Main Display', detail: 'Opens as a movable window on your own screen' }, ...displays.map((d) => ({ id: d.id, name: d.name, detail: `${d.width} × ${d.height}${d.isPrimary ? ' · this is your main display' : ''}` }))].map(
                (option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`setup-result ${draft.broadcastDisplayID === option.id ? 'selected' : ''}`}
                    aria-pressed={draft.broadcastDisplayID === option.id}
                    onClick={() => patch({ broadcastDisplayID: option.id })}
                  >
                    <span className="strong">{option.name}</span>
                    <span className="caption secondary">{option.detail}</span>
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="stack-16">
            <p className="secondary">Add the people who present weather. Their name can be shown as a lower third. This is optional.</p>
            {draft.presenters.length > 0 && (
              <div className="form-rows">
                {draft.presenters.map((presenter) => (
                  <div key={presenter.id} className="form-row">
                    <span>
                      {presenter.name} <span className="caption secondary">{presenter.title}</span>
                    </span>
                    <button
                      type="button"
                      className="btn icon"
                      aria-label={`Remove ${presenter.name}`}
                      onClick={() => patch({ presenters: draft.presenters.filter((p) => p.id !== presenter.id) })}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form
              className="row gap-8"
              onSubmit={(event) => {
                event.preventDefault()
                addPresenter()
              }}
            >
              <input type="text" className="grow" placeholder="Presenter name" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} />
              <input type="text" placeholder="Title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
              <button type="submit" className="btn" disabled={!newName.trim()}>
                Add
              </button>
            </form>
          </div>
        )}

        <footer className="row gap-8">
          {onCancel && (
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
          )}
          <span className="grow" />
          {step > 0 && (
            <button type="button" className="btn" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={!canContinue}
            onClick={() => (isLastStep ? finish() : setStep(step + 1))}
          >
            {isLastStep ? 'Finish' : 'Continue'}
          </button>
        </footer>
      </div>
    </div>
  )
}
