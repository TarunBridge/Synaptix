// ─────────────────────────────────────────────────────────────
// Platform abstraction.
//
// Synaptix runs in three environments:
//   1. Browser / installed PWA
//   2. Native Android (Capacitor WebView)
//   3. Native iOS (Capacitor WKWebView)
//
// Everything platform-specific is funnelled through this file so the rest of
// the app never branches on platform. Capacitor plugins are imported lazily so
// the pure-web build never pays for them and never crashes when they are absent.
// ─────────────────────────────────────────────────────────────

type Cap = {
  isNativePlatform?: () => boolean
  getPlatform?: () => string
}

function cap(): Cap | null {
  const w = window as unknown as { Capacitor?: Cap }
  return w.Capacitor ?? null
}

export function isNative(): boolean {
  return !!cap()?.isNativePlatform?.()
}

export function platform(): 'ios' | 'android' | 'web' {
  const p = cap()?.getPlatform?.()
  return p === 'ios' || p === 'android' ? p : 'web'
}

export function isStandalone(): boolean {
  if (isNative()) return true
  const nav = navigator as Navigator & { standalone?: boolean }
  return window.matchMedia('(display-mode: standalone)').matches || !!nav.standalone
}

// ── Haptics ──────────────────────────────────────────────────
// iOS Safari does not implement navigator.vibrate at all, and never will.
// The POP confirmation in Surgeon's Edge is therefore only real on:
//   · Android (web or native)
//   · iOS *native* via the Capacitor Haptics plugin (Taptic Engine)
// On iOS in a browser it degrades to the visual cue only.

type HapticsPlugin = {
  impact: (o: { style: string }) => Promise<void>
  notification: (o: { type: string }) => Promise<void>
  vibrate: (o: { duration: number }) => Promise<void>
}

let hapticsPlugin: HapticsPlugin | null = null
let hapticsLoaded = false

async function loadHaptics(): Promise<HapticsPlugin | null> {
  if (hapticsLoaded) return hapticsPlugin
  hapticsLoaded = true
  if (!isNative()) return null
  try {
    const mod = await import('@capacitor/haptics')
    hapticsPlugin = mod.Haptics as unknown as HapticsPlugin
  } catch {
    hapticsPlugin = null
  }
  return hapticsPlugin
}

/** Warm the plugin up before a training session so the first POP is not delayed. */
export function preloadHaptics() { void loadHaptics() }

export const hapticEngine = {
  available(): boolean {
    return isNative() || ('vibrate' in navigator && platform() !== 'ios')
  },

  /** Low-amplitude continuous bed communicating tissue resistance. */
  resistance(level: number) {
    const ms = Math.max(4, Math.round(level * 14))
    if (hapticsPlugin) {
      void hapticsPlugin.impact({ style: level > 0.66 ? 'HEAVY' : level > 0.33 ? 'MEDIUM' : 'LIGHT' })
      return
    }
    navigator.vibrate?.(ms)
  },

  /** A distinct cue each time a new resistance layer engages. */
  layer(index: number) {
    if (hapticsPlugin) {
      void hapticsPlugin.impact({ style: 'MEDIUM' })
      return
    }
    navigator.vibrate?.(Array.from({ length: index }, () => [22, 60]).flat())
  },

  /** The POP — short, sharp, unmistakable. */
  pop() {
    if (hapticsPlugin) {
      void hapticsPlugin.notification({ type: 'SUCCESS' })
      return
    }
    navigator.vibrate?.([0, 32, 24, 70])
  },

  complete() {
    if (hapticsPlugin) {
      void hapticsPlugin.notification({ type: 'SUCCESS' })
      return
    }
    navigator.vibrate?.([0, 40, 40, 40, 40, 120])
  },
}

// ── Motion permission ────────────────────────────────────────
// iOS 13+ requires DeviceMotionEvent.requestPermission() from inside a user
// gesture, over HTTPS. Native iOS grants sensors without the prompt.

type MotionCtor = { requestPermission?: () => Promise<'granted' | 'denied'> }

export async function requestMotionAccess(): Promise<boolean> {
  if (isNative()) return true
  const dme = (window as unknown as { DeviceMotionEvent?: MotionCtor }).DeviceMotionEvent
  if (typeof dme?.requestPermission === 'function') {
    try { return (await dme.requestPermission()) === 'granted' } catch { return false }
  }
  return typeof window !== 'undefined' && 'DeviceMotionEvent' in window
}

/** True when the platform will refuse motion without an explicit tap. */
export function motionNeedsGesture(): boolean {
  if (isNative()) return false
  const dme = (window as unknown as { DeviceMotionEvent?: MotionCtor }).DeviceMotionEvent
  return typeof dme?.requestPermission === 'function'
}

// ── Native chrome ────────────────────────────────────────────
/** Re-syncs native chrome after a theme change. */
export async function syncNativeTheme() {
  if (!isNative()) return
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    const dark = document.documentElement.dataset.theme === 'dark'
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
    if (platform() === 'android') {
      await StatusBar.setBackgroundColor({ color: dark ? '#15191C' : '#F4F4F4' })
    }
  } catch { /* plugin absent */ }
}

export async function initNativeShell() {
  document.documentElement.dataset.platform = platform()
  if (!isNative()) return
  document.documentElement.dataset.native = 'true'
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    const dark = document.documentElement.dataset.theme === 'dark'
    // Style.Light means light *content* (for a dark bar), and vice versa.
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
    if (platform() === 'android') {
      await StatusBar.setBackgroundColor({ color: dark ? '#15191C' : '#F4F4F4' })
    }
  } catch { /* plugin absent */ }
  void loadHaptics()
}

// ── Service worker registration (PWA install) ────────────────
export function registerServiceWorker() {
  if (isNative()) return                 // native shell serves its own assets
  if (!('serviceWorker' in navigator)) return

  // NEVER register during development. Preview environments are served over
  // HTTPS, so the worker installs happily and then serves its cached shell —
  // which makes source edits look like they had no effect. Any worker left
  // behind by a previous production build is torn down here too, along with
  // its caches, so a dev session always reflects the running source.
  if (import.meta.env.DEV) {
    void navigator.serviceWorker.getRegistrations?.()
      .then((rs) => Promise.all(rs.map((r) => r.unregister())))
      .then(() => caches?.keys?.())
      .then((keys) => Promise.all((keys ?? []).map((k) => caches.delete(k))))
      .catch(() => {})
    return
  }

  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {})
  })
}

// ── Capability report, surfaced in Sensor Preparation ────────
export interface Capabilities {
  platform: 'ios' | 'android' | 'web'
  native: boolean
  installed: boolean
  motion: boolean
  motionNeedsGesture: boolean
  haptics: boolean
  hapticsNote: string | null
}

export function capabilities(): Capabilities {
  const p = platform()
  const haptics = hapticEngine.available()
  return {
    platform: p,
    native: isNative(),
    installed: isStandalone(),
    motion: typeof window !== 'undefined' && 'DeviceMotionEvent' in window,
    motionNeedsGesture: motionNeedsGesture(),
    haptics,
    hapticsNote: !haptics && p === 'ios'
      ? 'iOS browsers cannot produce haptics. Install the native build for Taptic feedback.'
      : !haptics
      ? 'This device reports no vibration hardware.'
      : null,
  }
}
