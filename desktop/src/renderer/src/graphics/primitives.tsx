import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  fontStack,
  type GraphicSettings,
  type PresenterSafeArea
} from '../../../shared/models'

const LINE_HEIGHT = 1.2

/**
 * Text that shrinks (down to `minScale`) to stay within `lines` lines of its box instead of
 * clipping or overlapping a neighbor — the broadcast templates rely on this for long NWS wording.
 */
export function FitText({
  text,
  className = '',
  minScale = 1,
  lines = 1
}: {
  text: string
  className?: string
  minScale?: number
  lines?: number
}): ReactNode {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = ref.current
    const view = element?.ownerDocument.defaultView
    if (!element || !view) return

    const fit = (): void => {
      element.style.fontSize = ''
      if (minScale >= 1) return
      const base = parseFloat(view.getComputedStyle(element).fontSize)
      if (!base) return

      if (lines === 1) {
        if (element.scrollWidth > element.clientWidth && element.clientWidth > 0) {
          const scale = Math.max(minScale, element.clientWidth / element.scrollWidth)
          element.style.fontSize = `${Math.floor(base * scale * 100) / 100}px`
        }
        return
      }

      // Measure the unclamped height at each candidate size until it fits the line budget.
      element.style.webkitLineClamp = 'unset'
      element.style.display = 'block'
      for (let scale = 1; ; scale = Math.max(minScale, scale - 0.05)) {
        const size = base * scale
        element.style.fontSize = `${size}px`
        if (element.scrollHeight <= Math.ceil(size * LINE_HEIGHT * lines) + 1 || scale <= minScale) break
      }
      element.style.display = ''
      element.style.webkitLineClamp = String(lines)
    }

    fit()
    let cancelled = false
    // Web fonts change text metrics once they finish loading, which can be after first paint.
    const fonts = element.ownerDocument.fonts
    void fonts.ready.then(() => {
      if (!cancelled) fit()
    })
    fonts.addEventListener('loadingdone', fit)
    const observer = new view.ResizeObserver(fit)
    if (element.parentElement) observer.observe(element.parentElement)
    return () => {
      cancelled = true
      fonts.removeEventListener('loadingdone', fit)
      observer.disconnect()
    }
  }, [text, minScale, lines])

  return (
    <div
      ref={ref}
      className={`bg-fit ${lines === 1 ? 'single' : 'multi'} ${className}`}
      style={lines === 1 ? undefined : ({ WebkitLineClamp: lines } as CSSProperties)}
    >
      {text}
    </div>
  )
}

/** Fixed 1920x1080 frame with safe margins and an optional presenter chroma-key gap. */
export function BroadcastCanvas({
  safeArea,
  className = '',
  attribution = false,
  look,
  children
}: {
  safeArea: PresenterSafeArea
  className?: string
  attribution?: boolean
  look: GraphicLook
  children: ReactNode
}): ReactNode {
  return (
    // Keyed by font so text that shrinks to fit is measured again when the font changes.
    <div
      key={look.fontFamily}
      className={`bg-canvas safe-${safeArea} ${look.keyColor ? 'chroma' : ''}`}
      style={lookStyle(look)}
    >
      <div className={`bg-content ${className}`}>{children}</div>
      {attribution && <DeveloperAttribution />}
    </div>
  )
}

/** The font and (for keyed output) key colour shared by everything drawn on a graphic. */
export type GraphicLook = Pick<GraphicSettings, 'fontFamily' | 'keyColor'>

export function lookStyle(look: GraphicLook): CSSProperties {
  return { fontFamily: fontStack(look.fontFamily), '--key': look.keyColor ?? undefined } as CSSProperties
}

/**
 * The small developer credit in the bottom-right corner of a weather graphic. It sits in the
 * strip between the bottom of the content area and the title-safe edge, so it can never
 * overlap weather data, the radar credits, or the presenter lower third.
 */
export function DeveloperAttribution(): ReactNode {
  return <div className="bg-attribution">Campus Weather by FlovereX</div>
}

/**
 * The canvas for every weather graphic (not standby or the test pattern): the shared frame
 * plus the developer credit when it is enabled for this rendering.
 */
export function WeatherCanvas({
  settings,
  className,
  children
}: {
  settings: GraphicSettings
  className?: string
  children: ReactNode
}): ReactNode {
  return (
    <BroadcastCanvas
      safeArea={settings.safeArea}
      className={className}
      attribution={settings.showAttribution}
      look={settings}
    >
      {children}
    </BroadcastCanvas>
  )
}

/** Usable content area inside the safe margins, for layouts that need exact pixel math. */
export function contentSize(safeArea: PresenterSafeArea): { width: number; height: number } {
  const margin = 76
  const gap = CANVAS_WIDTH * 0.32
  return {
    width: CANVAS_WIDTH - (safeArea === 'left' ? gap : margin) - (safeArea === 'right' ? gap : margin),
    height: CANVAS_HEIGHT - margin * 2
  }
}

/** Consistent brand header used across every broadcast graphic template. */
export function GraphicHeader({ brand, subtitle }: { brand: string; subtitle: string }): ReactNode {
  return (
    <div className="bg-header">
      <FitText text={brand} className="f-brand" minScale={0.7} />
      <div className="f-subtitle c-accent subtitle">{subtitle}</div>
    </div>
  )
}

/** A single stat panel (label + value) used to build broadcast stat grids. */
export function StatCard({
  label,
  value,
  valueClass = 'f-stat'
}: {
  label: string
  value: string
  valueClass?: string
}): ReactNode {
  return (
    <div className="bg-stat bg-card">
      <div className="f-label c-blue label">{label}</div>
      <FitText text={value} className={valueClass} minScale={0.6} />
    </div>
  )
}

function FallbackIcon(): ReactNode {
  return (
    <svg viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">
      <circle cx="24" cy="22" r="10" />
      <g stroke="currentColor" strokeWidth="3.5" strokeLinecap="round">
        <path d="M24 4v5M24 35v5M6 22h5M37 22h5M11.3 9.3l3.5 3.5M33.2 31.2l3.5 3.5M11.3 34.7l3.5-3.5M33.2 12.8l3.5-3.5" />
      </g>
      <path d="M22 56a11 11 0 0 1 1.6-21.9A15 15 0 0 1 52 36.5 10 10 0 0 1 50 56Z" />
    </svg>
  )
}

/**
 * Shows an already-downloaded NWS icon; falls back to a generic symbol so a missing icon
 * never blocks rendering or export. Split icons (two conditions in one image) are scaled
 * to fit, never stretched or cropped.
 */
export function IconTile({
  url,
  icons,
  size
}: {
  url: string | null
  icons: Record<string, string>
  size: number
}): ReactNode {
  const image = url ? icons[url] : undefined
  return (
    <div className="bg-icon" style={{ width: size, height: size }}>
      {image ? <img src={image} alt="" draggable={false} /> : <FallbackIcon />}
    </div>
  )
}

/**
 * Scales a fixed 1920x1080 graphic uniformly: `fit-width` fills the available width at exact
 * 16:9 (operator previews); `contain` letterboxes inside whatever box it's given (live output).
 */
export function ScaledCanvas({
  mode,
  className = '',
  children
}: {
  mode: 'fit-width' | 'contain'
  className?: string
  children: ReactNode
}): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState({ scale: 0, left: 0, top: 0 })

  useLayoutEffect(() => {
    const element = ref.current
    const view = element?.ownerDocument.defaultView
    if (!element || !view) return

    const measure = (): void => {
      const { clientWidth: width, clientHeight: height } = element
      const scale =
        mode === 'fit-width' ? width / CANVAS_WIDTH : Math.min(width / CANVAS_WIDTH, height / CANVAS_HEIGHT)
      const next = {
        scale,
        left: mode === 'contain' ? (width - CANVAS_WIDTH * scale) / 2 : 0,
        top: mode === 'contain' ? (height - CANVAS_HEIGHT * scale) / 2 : 0
      }
      setLayout((previous) =>
        previous.scale === next.scale && previous.left === next.left && previous.top === next.top ? previous : next
      )
    }

    measure()
    const observer = new view.ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [mode])

  return (
    <div ref={ref} className={`scaled-canvas ${mode} ${className}`}>
      <div
        className="scaled-inner"
        style={{
          left: layout.left,
          top: layout.top,
          transform: `scale(${layout.scale})`,
          visibility: layout.scale > 0 ? 'visible' : 'hidden'
        }}
      >
        {children}
      </div>
    </div>
  )
}
