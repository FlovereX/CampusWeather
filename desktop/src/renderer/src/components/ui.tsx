import { Pencil, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { LoadStatus, OverridableValue } from '../../../shared/models'
import { cur, isOverridden, resetOverride, withEditedText } from '../../../shared/overridable'
import { ScaledCanvas } from '../graphics/primitives'

/** Scales a fixed 1920x1080 broadcast graphic down to the available width at exact 16:9. */
export function GraphicPreview({ maxWidth, children }: { maxWidth?: number; children: ReactNode }): ReactNode {
  return (
    <div className="preview" style={{ maxWidth }}>
      <ScaledCanvas mode="fit-width">{children}</ScaledCanvas>
    </div>
  )
}

export function StatusPill({ status }: { status: LoadStatus }): ReactNode {
  const text = {
    idle: 'Idle',
    loading: 'Loading',
    updated: 'Updated',
    error: `Error: ${status.kind === 'error' ? status.message : ''}`
  }[status.kind]
  return (
    <span className={`status-pill ${status.kind}`}>
      <span className="dot" />
      {text}
    </span>
  )
}

/** A short-lived success message ("Exported 1920×1080 PNG") that clears itself. */
export function useConfirmation(): [string | null, (message: string) => void] {
  const [message, setMessage] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const show = useCallback((text: string) => {
    clearTimeout(timer.current)
    setMessage(text)
    timer.current = setTimeout(() => setMessage(null), 3000)
  }, [])
  return [message, show]
}

export function Segmented<T extends string>({
  value,
  options,
  labels,
  onChange,
  ariaLabel
}: {
  value: T
  options: readonly T[]
  labels: Record<T, string>
  onChange(value: T): void
  ariaLabel: string
}): ReactNode {
  return (
    <div className="segmented" role="radiogroup" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === value}
          className={option === value ? 'selected' : ''}
          onClick={() => onChange(option)}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  )
}

export function Toggle({
  label,
  checked,
  onChange
}: {
  label: string
  checked: boolean
  onChange(checked: boolean): void
}): ReactNode {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="track" />
      <span>{label}</span>
    </label>
  )
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }): ReactNode {
  return <div className={`panel ${className}`}>{children}</div>
}

export function Modal({ children, onClose }: { children: ReactNode; onClose(): void }): ReactNode {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  )
}

export function OverridePanel({
  title,
  onReset,
  children
}: {
  title: string
  onReset(): void
  children: ReactNode
}): ReactNode {
  return (
    <div className="override-panel">
      <div className="row between">
        <h3>{title}</h3>
        <button type="button" className="btn danger" onClick={onReset}>
          Reset All to API Values
        </button>
      </div>
      <Panel className="override-fields">{children}</Panel>
    </div>
  )
}

export function OverrideField({
  title,
  value,
  onChange,
  onUseShortVersion
}: {
  title: string
  value: OverridableValue
  onChange(value: OverridableValue): void
  /** Optional secondary action, e.g. "Use Short Broadcast Version". */
  onUseShortVersion?: () => void
}): ReactNode {
  return (
    <label className="override-field">
      <span className="title">{title}</span>
      <input type="text" value={cur(value)} onChange={(event) => onChange(withEditedText(value, event.target.value))} />
      {onUseShortVersion && (
        <button type="button" className="btn link" onClick={onUseShortVersion}>
          Use Short Broadcast Version
        </button>
      )}
      {isOverridden(value) && (
        <>
          <span className="overridden" title="Manually overridden; differs from NWS data">
            <Pencil size={14} />
          </span>
          <button
            type="button"
            className="btn icon"
            title="Reset to automatic value"
            aria-label={`Reset ${title} to automatic value`}
            onClick={() => onChange(resetOverride(value))}
          >
            <Undo2 size={15} />
          </button>
        </>
      )}
    </label>
  )
}

/** A numeric field that only commits values that parse, so half-typed input never corrupts the setting. */
export function NumberField({ value, onChange }: { value: number; onChange(value: number): void }): ReactNode {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        const parsed = Number(event.target.value)
        if (event.target.value.trim() !== '' && Number.isFinite(parsed)) onChange(parsed)
      }}
      onBlur={() => setText(String(value))}
    />
  )
}
