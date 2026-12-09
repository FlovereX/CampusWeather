import { X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { GraphicPreview, Modal } from '../components/ui'
import { AlertGraphic } from '../graphics/Graphics'
import { takeGraphic, useLiveControl } from '../store/rundown'
import { graphicSettings, useSettings } from '../store/settings'

/** Shown on every screen when a weather alert appears mid-session, until taken or dismissed. */
export function NewAlertBanner(): ReactNode {
  const alert = useLiveControl((state) => state.pendingNewAlert)
  const settings = graphicSettings(useSettings(), 'live')
  const [showPreview, setShowPreview] = useState(false)
  if (!alert) return null

  const dismiss = (): void => useLiveControl.setState({ pendingNewAlert: null })

  return (
    <div className="alert-banner row gap-16" role="alert">
      <div>
        <h3 className="bad">NEW WEATHER ALERT</h3>
        <div className="strong">{alert.event}</div>
      </div>
      <span className="grow" />
      <button type="button" className="btn" onClick={() => setShowPreview(true)}>
        PREVIEW ALERT
      </button>
      <button
        type="button"
        className="btn primary"
        onClick={() => {
          takeGraphic('alert', alert)
          dismiss()
        }}
      >
        TAKE ALERT
      </button>
      <button type="button" className="btn icon" aria-label="Dismiss" onClick={dismiss}>
        <X size={16} />
      </button>

      {showPreview && (
        <Modal onClose={() => setShowPreview(false)}>
          <div className="stack-16" style={{ width: 640 }}>
            <GraphicPreview>
              <AlertGraphic alert={alert} settings={settings} />
            </GraphicPreview>
            <div className="row center">
              <button type="button" className="btn" onClick={() => setShowPreview(false)}>
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
