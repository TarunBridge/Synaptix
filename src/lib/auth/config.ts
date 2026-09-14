// ─────────────────────────────────────────────────────────────
// Synaptix — committed backend config.
//
// These are PUBLIC, client-safe values. The Supabase URL and the anon /
// publishable key are designed to ship inside the app bundle — they are
// NOT secrets (the secret / service_role key is the true secret, and it
// is never referenced here). Every table is guarded by Row-Level Security.
//
// Keeping them here (rather than only in a gitignored .env) means the
// real backend is always active in a build, even when an .env file
// doesn't travel with a workspace download — which is exactly why the
// phone build was falling back to the prototype demo earlier.
// ─────────────────────────────────────────────────────────────

export const SUPABASE_URL = 'https://qljglzlnlbypjeagtukr.supabase.co'

// Public anon JWT (the "publishable" equivalent). Safe to ship.
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFsamdsemxubGJ5cGplYWd0dWtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg5NjY3ODgsImV4cCI6MjEwNDU0Mjc4OH0.Bd0SAAqI-kWiFSdE307cojP4ZUkaMaBPLzQJCJ6DFHk'
