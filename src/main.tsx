import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'
import { initNativeShell } from './lib/platform'
import { BUILD_LINE } from './lib/version'
import { applyPrefs, loadPrefs } from './lib/theme'

// Applied before React mounts so there is no flash of the wrong theme.
applyPrefs(loadPrefs())

/*
 * The build identity, in the device log.
 *
 * `adb logcat | Select-String synaptix` answers "is this the new APK?" without
 * needing to sign in and scroll to the bottom of Profile, which is where the
 * question usually gets asked and the answer is hardest to find.
 */
console.info(`[synaptix] ${BUILD_LINE}`)

void initNativeShell()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
