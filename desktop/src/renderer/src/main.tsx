import '@fontsource-variable/inter'
import '@fontsource-variable/montserrat'
import '@fontsource-variable/nunito'
import '@fontsource-variable/oswald'
import '@fontsource-variable/roboto-slab'
import '@fontsource-variable/source-sans-3'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './app.css'
import './graphics/graphics.css'
import { fontStack } from '../../shared/models'
import { RenderHost } from './RenderHost'
import { useSettings } from './store/settings'

const view = new URLSearchParams(window.location.search).get('view')

// Load the chosen broadcast font up front so the first graphic is never measured with a
// fallback face. (The export renderer loads each scene's font itself.)
void document.fonts.load(`700 48px ${fontStack(useSettings.getState().graphicFont)}`).finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>{view === 'render' ? <RenderHost /> : <App />}</StrictMode>
  )
})
