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
