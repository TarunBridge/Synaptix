import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'
import { initNativeShell, registerServiceWorker } from './lib/platform'
import { applyPrefs, loadPrefs } from './lib/theme'

// Applied before React mounts so there is no flash of the wrong theme.
applyPrefs(loadPrefs())

void initNativeShell()
registerServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
