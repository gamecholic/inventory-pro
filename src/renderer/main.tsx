import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import './i18n'
// Installs `window.api` over HTTP to the local Blood backend.
import './lib/http-api'
import { registerServiceWorker } from './lib/pwa'

registerServiceWorker()

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')



createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
)
