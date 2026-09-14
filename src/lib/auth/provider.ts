// ─────────────────────────────────────────────────────────────
// Auth backend selector.
//
// The app's screens call one set of signatures. This module decides
// which backend answers them:
//
//   VITE_AUTH_MODE:
//     'auto'      (default) → use Supabase when configured, else the demo
//     'supabase'  → always Supabase; throws "hard-fail" if unconfigured
//     'demo'      → always the in-memory/localStorage demo (prototype)
//
// FINAL BUILD: set VITE_AUTH_MODE=supabase. The demo is then unreachable
// and an unconfigured backend is an explicit hard error (never a silent
// fallback), which is what a graded/portfolio deployment should look like.
// ─────────────────────────────────────────────────────────────

import { isBackendConfigured } from '../supabase'

export type AuthMode = 'auto' | 'supabase' | 'demo'

export function authMode(): AuthMode {
  const raw = (import.meta.env.VITE_AUTH_MODE as AuthMode | undefined) ?? 'auto'
  return raw === 'supabase' || raw === 'demo' ? raw : 'auto'
}

/** True when the screens should talk to real Supabase. */
export function useRealBackend(): boolean {
  const mode = authMode()
  if (mode === 'demo') return false
  if (mode === 'supabase') {
    // Hard-fail: do NOT quietly fall back to the unencrypted prototype.
    if (!isBackendConfigured()) {
      throw new Error(
        'Synaptix is in production auth mode but Supabase is not configured. ' +
          'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
      )
    }
    return true
  }
  // auto
  return isBackendConfigured()
}
