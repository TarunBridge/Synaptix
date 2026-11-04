// ─────────────────────────────────────────────────────────────
// Platform abstraction.
//
// Synaptix ships as a native Android app: the React build runs inside a
// Capacitor WebView. Everything that touches the device - haptics, motion
// sensors, the status bar - is funnelled through this file so no screen has
// to know whether a plugin is present. Plugins are imported lazily so a
// desktop browser used during development still loads the app rather than
// crashing on a missing bridge.
//
// The iOS project was removed in v2.7.2 and the PWA service worker in
// v2.10.4, so there is exactly one target: Android.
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

export function platform(): 'android' | 'web' {
  return cap()?.getPlatform?.() === 'android' ? 'android' : 'web'
}

// ── The Android hardware back button ─────────────────────────
//
// WHY THIS EXISTS
//   Nothing listened for `backButton`, so the key fell through to the WebView's
//   own history. The signup wizard keeps its steps in component state rather
//   than in the URL, so there was no history entry per step: one press left the
//   entire flow and landed back on the welcome screen, and on a screen with
//   nothing behind it the press walked out of the app altogether. The on-screen
//   back arrow and the phone's back key did different things, which is exactly
//   what makes an app feel broken.
//
//   Handlers are a stack. A screen pushes one while it is mounted - the wizard
//   uses it to step back, the way the arrow does - and anything it does not
//   claim falls through to the app-level handler registered in App.tsx, which
//   walks the router and finally minimises instead of dumping the user out of a
//   half-filled signup.
//
//   The plugin is read off window.Capacitor.Plugins rather than imported, for
//   the reason recorded at the top of lib/notifications.ts: a dynamic import of
//   a Capacitor plugin can stall indefinitely on the native bridge, and one
//   unguarded await is enough to wedge a feature for the whole session.

type AppPlugin = {
  addListener: (
    event: 'backButton',
    cb: () => void,
  ) => Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> }
  exitApp: () => Promise<void>
  minimizeApp: () => Promise<void>
}

function appPlugin(): AppPlugin | null {
  const w = window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }
  const p = w.Capacitor?.Plugins?.App
  return (p ?? null) as AppPlugin | null
}

/** Returns true when it has dealt with the key, false to let the next one try. */
type BackHandler = () => boolean

const backStack: BackHandler[] = []
let backAttached = false

/**
 * Handle the hardware back button while the calling screen is mounted.
 *
 * The most recently pushed handler runs first, so a screen always precedes the
 * app-level fallback. Returning false passes the key down to the handler below,
 * which is how the wizard says "not mine, at the first step" without having to
 * know what sits underneath it.
 */
export function pushBackHandler(h: BackHandler): () => void {
  if (!isNative()) return () => {}
  backStack.push(h)
  attachBackListener()
  return () => {
    const i = backStack.lastIndexOf(h)
    if (i >= 0) backStack.splice(i, 1)
  }
}

/** Leave the app without losing anything: Android's own "home", not a kill. */
export function leaveApp(): void {
  const app = appPlugin()
  if (!app) return
  void Promise.resolve(app.minimizeApp()).catch(() => { /* not supported: nothing to do */ })
}

function attachBackListener(): void {
  if (backAttached) return
  const app = appPlugin()
  if (!app?.addListener) return
  backAttached = true
  void Promise.resolve(app.addListener('backButton', () => {
    for (let i = backStack.length - 1; i >= 0; i--) {
      try {
        if (backStack[i]()) return
      } catch {
        /* a broken screen must not swallow the key; fall through */
      }
    }
    // Nothing claimed it: behave like Android's home button rather than
    // closing the app over somebody's half-finished signup.
    leaveApp()
  })).catch(() => { /* listener refused: the key keeps its default behaviour */ })
}

// ── Haptics ──────────────────────────────────────────────────
// The native build drives the vibration motor through the Capacitor Haptics
// plugin. In a development browser it falls back to navigator.vibrate, and
// where that is absent the cue degrades to the visual one.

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
    return isNative() || 'vibrate' in navigator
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
// Android grants the motion sensors to the WebView without a prompt, so this
// only has to report whether the sensor API exists at all.

export async function requestMotionAccess(): Promise<boolean> {
  if (isNative()) return true
  return typeof window !== 'undefined' && 'DeviceMotionEvent' in window
}

// ── Native chrome ────────────────────────────────────────────
/** Re-syncs native chrome after a theme change. */
export async function syncNativeTheme() {
  if (!isNative()) return
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    const dark = document.documentElement.dataset.theme === 'dark'
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
    await StatusBar.setBackgroundColor({ color: dark ? '#15191C' : '#F4F4F4' })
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
    await StatusBar.setBackgroundColor({ color: dark ? '#15191C' : '#F4F4F4' })
  } catch { /* plugin absent */ }
  void loadHaptics()
}

// ── Capability report, surfaced in Sensor Preparation ────────
export interface Capabilities {
  platform: 'android' | 'web'
  native: boolean
  motion: boolean
  haptics: boolean
  hapticsNote: string | null
}

export function capabilities(): Capabilities {
  const haptics = hapticEngine.available()
  return {
    platform: platform(),
    native: isNative(),
    motion: typeof window !== 'undefined' && 'DeviceMotionEvent' in window,
    haptics,
    hapticsNote: haptics ? null : 'This device reports no vibration hardware.',
  }
}


/**
 * Called when the app returns to the foreground.
 *
 * A verification decision is made by somebody else, on a different device, in the
 * review desk. Before this, the person who had just been verified saw nothing change
 * until they signed out and back in: the app had loaded their status once at sign-in
 * and never asked again. Coming back to the app is the natural moment to re-ask, and
 * it is cheap - one small read.
 */
export function onAppResume(handler: () => void): () => void {
  const w = window as unknown as {
    Capacitor?: { Plugins?: { App?: { addListener?: (e: string, cb: () => void) => Promise<unknown> | unknown } } }
  }
  const app = w.Capacitor?.Plugins?.App
  if (app?.addListener) {
    // Fire on native resume, and also on the browser's own visibility change,
    // because a Capacitor WebView does not always forward both.
    void app.addListener('appStateChange', () => handler())
  }
  const docHandler = () => { if (document.visibilityState === 'visible') handler() }
  document.addEventListener('visibilitychange', docHandler)
  return () => document.removeEventListener('visibilitychange', docHandler)
}
