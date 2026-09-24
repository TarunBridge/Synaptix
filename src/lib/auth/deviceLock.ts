// ─────────────────────────────────────────────────────────────
// Device unlock - fingerprint / face / device PIN.
//
// WHAT THIS IS, AND WHAT IT IS NOT
//
//   This is a LOCAL convenience lock. It asks the operating system to
//   confirm the person holding the phone is its owner, and on success it
//   lets an existing, already-authenticated session continue.
//
//   It is NOT an account credential. It proves nothing to the server, it
//   cannot sign anybody in, and it carries no secret. Someone who steals
//   the handset and the passcode gets past it; someone who takes the app
//   off the device gets nothing, because there is nothing here to take.
//
// WHY NOT PASSKEYS
//   A passkey is a real credential: a WebAuthn key pair the server can
//   verify. That requires the app to run on a REGISTERED DOMAIN, because
//   WebAuthn binds credentials to an origin. This app is served from
//   https://localhost inside a WebView, so there is no origin to bind to.
//   Shipping a "Passkey" button over biometric device unlock would be a
//   lie about where the trust lives, so the option is named for what it
//   actually does.
//
//   Making passkeys real needs: a registered domain, a hosted
//   .well-known/assetlinks.json, Capacitor 8, and the native Credential
//   Manager. That is open item 15, not a missing line of code.
// ─────────────────────────────────────────────────────────────

import { isNative } from '../platform'

const ENABLED_KEY = 'synaptix.deviceLock'

export type BiometryKind = 'FINGERPRINT' | 'FACE' | 'IRIS' | 'CREDENTIAL' | 'NONE'

export interface LockCapability {
  available: boolean
  kind: BiometryKind
  /** Human-readable reason when unavailable, for the Security screen. */
  reason?: string
}

/** Lazily loaded so the web build never pulls the native module in. */
async function plugin() {
  const m = await import('@aparajita/capacitor-biometric-auth')
  return m.BiometricAuth
}

/**
 * Never let a plugin call hang the UI.
 *
 * The toggle previously sat on "Checking this device..." forever, because a
 * version mismatch meant checkBiometry() resolved against a different
 * Capacitor bridge and the promise never settled. The mismatch is fixed, but
 * an unbounded await on a native bridge is a bad bet regardless: if the
 * bridge is missing the UI should say so, not wait.
 */
function withTimeout<T>(pr: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    pr,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)),
  ])
}

/** What this handset can actually do. */
export async function capability(): Promise<LockCapability> {
  if (!isNative()) {
    return {
      available: false, kind: 'NONE',
      reason: 'Device unlock is only available in the installed app.',
    }
  }
  // Is the native plugin actually registered with the bridge? A plugin that
  // is present in JS but missing from capacitor.plugins.json accepts calls
  // and never answers them, which is indistinguishable from a hang. Asking
  // the bridge first turns that into a clear message.
  try {
    const { Capacitor } = await import('@capacitor/core')
    if (!Capacitor.isPluginAvailable('BiometricAuth')) {
      return {
        available: false, kind: 'NONE',
        reason: 'The unlock plugin is not in this build. Rebuild with npm run sync:web, then Clean Project.',
      }
    }
  } catch { /* fall through and try anyway */ }

  try {
    const BiometricAuth = await withTimeout(plugin(), 4000)
    const info = await withTimeout(BiometricAuth.checkBiometry(), 4000)
    if (!info.isAvailable && !info.strongBiometryIsAvailable) {
      return {
        available: false, kind: 'NONE',
        reason: info.reason || 'No fingerprint or face unlock is enrolled on this device.',
      }
    }
    const raw = String(info.biometryType ?? '').toLowerCase()
    const kind: BiometryKind =
      raw.includes('face') ? 'FACE'
      : raw.includes('iris') ? 'IRIS'
      : raw.includes('finger') || raw.includes('touch') ? 'FINGERPRINT'
      : 'CREDENTIAL'
    return { available: true, kind }
  } catch (e) {
    const timedOut = e instanceof Error && e.message === 'timeout'
    return {
      available: false, kind: 'NONE',
      reason: timedOut
        ? 'The device unlock service did not respond. Reinstall the app if this persists.'
        : 'This device did not report any unlock method.',
    }
  }
}

export function label(kind: BiometryKind): string {
  switch (kind) {
    case 'FACE': return 'Face unlock'
    case 'IRIS': return 'Iris unlock'
    case 'FINGERPRINT': return 'Fingerprint'
    default: return 'Device unlock'
  }
}

/** Prompt the OS. Resolves true only on a genuine success. */
export async function verify(reason = 'Unlock Synaptix'): Promise<boolean> {
  if (!isNative()) return false
  try {
    const BiometricAuth = await plugin()
    await BiometricAuth.authenticate({
      reason,
      cancelTitle: 'Cancel',
      androidTitle: 'Unlock Synaptix',
      androidSubtitle: reason,
      // Let the device passcode stand in. Refusing it would lock out anyone
      // whose sensor is wet, worn, or simply unenrolled.
      allowDeviceCredential: true,
    })
    return true
  } catch {
    // Cancelled, failed, or locked out after too many attempts.
    return false
  }
}

// ── Preference ───────────────────────────────────────────────
// Deliberately a local flag. There is no server-side state, because the
// lock grants nothing server-side.

export function isEnabled(): boolean {
  try { return localStorage.getItem(ENABLED_KEY) === '1' } catch { return false }
}

export async function enable(): Promise<boolean> {
  // Prove the sensor works before promising the user it is protecting them.
  const ok = await verify('Confirm to turn on device unlock')
  if (!ok) return false
  try { localStorage.setItem(ENABLED_KEY, '1') } catch { /* private mode */ }
  return true
}

export function disable(): void {
  try { localStorage.removeItem(ENABLED_KEY) } catch { /* ignore */ }
}
