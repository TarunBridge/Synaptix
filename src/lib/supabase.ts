// ─────────────────────────────────────────────────────────────
// Supabase client (single source of truth for the app's backend).
//
// SECURITY: only the PUBLISHABLE / anon key is read here. That key is
// safe to expose (it is not a secret) because every table is guarded by
// Row-Level Security. The sb_secret_ / service_role key must NEVER be
// referenced from this file or any client code.
// ─────────────────────────────────────────────────────────────

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  SUPABASE_URL, SUPABASE_ANON_KEY,
} from './auth/config'

// .env overrides win when present; otherwise use the committed public config
// so the real backend is always active in a shipped build.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || SUPABASE_URL
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || SUPABASE_ANON_KEY

let client: SupabaseClient | null = null

/** True when the app can talk to Supabase (always, via committed config). */
export function isBackendConfigured(): boolean {
  return Boolean(url && key)
}

/** Lazily build and cache the Supabase client. Throws if unconfigured. */
export function getSupabase(): SupabaseClient {
  if (client) return client
  if (!isBackendConfigured()) {
    throw new Error(
      'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.',
    )
  }
  client = createClient(url!, key!, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false, // Capacitor app, no URL-based sessions
    },
  })
  return client
}

/** For tests and logout flows that need to reset the cached singleton. */
export function resetSupabase(): void {
  client = null
}
