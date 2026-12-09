import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { fontStack, type GraphicScene } from '../../shared/models'
import { SceneView } from './graphics/Graphics'

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

/**
 * Root of the hidden export renderer. Draws one scene at a time at exactly 1920x1080 and tells
 * the main process when it is fully painted (fonts loaded, every image decoded) and safe to capture.
 */
export function RenderHost(): ReactNode {
  const [job, setJob] = useState<{ id: number; scene: GraphicScene } | null>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const unsubscribe = window.csw.render.onScene((id, scene) => setJob({ id, scene }))
    window.csw.render.hello()
    return unsubscribe
  }, [])

  useLayoutEffect(() => {
    if (!job) return
    let cancelled = false
    void (async () => {
      // Built-in fonts only download when first used, so ask for this scene's font explicitly
      // and let layout settle before trusting `fonts.ready`.
      await document.fonts.load(`700 48px ${fontStack(job.scene.settings.fontFamily)}`).catch(() => undefined)
      await nextFrame()
      await document.fonts.ready
      const images = [...(root.current?.querySelectorAll('img') ?? [])]
      await Promise.all(images.map((image) => image.decode().catch(() => undefined)))
      // Two frames: one for any text re-fit after fonts settled, one to present the result.
      await nextFrame()
      await nextFrame()
      if (!cancelled) window.csw.render.ready(job.id)
    })()
    return () => {
      cancelled = true
    }
  }, [job])

  return (
    <div ref={root} className="render-host">
      {job && <SceneView key={job.id} scene={job.scene} />}
    </div>
  )
}
