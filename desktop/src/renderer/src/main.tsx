import '@fontsource-variable/nunito'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './app.css'
import './graphics/graphics.css'
import { RenderHost } from './RenderHost'

const view = new URLSearchParams(window.location.search).get('view')

// Load the broadcast font up front so the first graphic is never measured with a fallback face.
void document.fonts.load('700 48px "Nunito Variable"').finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>{view === 'render' ? <RenderHost /> : <App />}</StrictMode>
  )
})
