// ─────────────────────────────────────────────────────────────
// Supabase auth adapter — real email OTP + TOTP behind the app.
//
// This is the SECURITY BOUNDARY. All auth state now lives in Supabase
// (server-side), not localStorage. Functions here return plain data so
// higher-level app code (app.ts) can keep its existing screen surface.
//
// Flow (stages 1–2 of the backend plan):
//   signInWithEmailOtp  → Supabase emails a 6-digit code
//   verifyEmailOtp      → exchanges code for a real session
//   enrollTotp          → creates a TOTP factor (Google Authenticator etc.)
//   verifyTotp          → confirms the factor (fills QR/secret screen)
//   signInTotp          → step-up to AAL2 during login
// ─────────────────────────────────────────────────────────────

import { getSupabase } from '../supabase'

export interface OtpOptions {
  email: string
  /** Optional redirect target for the emailed link. */
  redirectTo?: string
  shouldCreateUser?: boolean
}

/** Ask Supabase to send a one-time code to the user's email. */
export async function sendEmailOtp({
  email,
  redirectTo,
  shouldCreateUser = true,
}: OtpOptions): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const sb = getSupabase()
  const { error } = await sb.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: {
      shouldCreateUser,
      // In a real deployment this points at a page that completes the OTP.
      ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
    },
  })
  if (error) {
    // Surface the real cause instead of a bare object.
    console.error('[synaptix] signInWithOtp error:', error)
    const message = asMessage(error)
    // An empty message means the "error" carried no information at all —
    // treat it as success rather than showing the user a blank red box.
    if (!message) return { ok: true, email: email.trim().toLowerCase() }
    return { ok: false, error: message }
  }
  return { ok: true, email: email.trim().toLowerCase() }
}

/** Coerce any error payload to a readable string (never a bare object). */
function asMessage(e: unknown): string {
  if (e == null) return 'Something went wrong.'
  if (typeof e === 'string') return friendly(e)
  if (e instanceof Error) return friendly(e.message)

  if (typeof e === 'object') {
    const obj = e as Record<string, unknown>
    const msg = obj?.message ?? obj?.error_description ?? (obj?.error as string)
    const code = obj?.code ? String(obj.code) : ''
    // Supabase returns {} on some SUCCESS paths. An empty object carries no
    // message, code or status — never render that as a red failure.
    if (!msg && !code && Object.keys(obj).length === 0) {
      return ''
    }
    // Send/delivery failures surface as 500 "Error sending ... email".
    const raw = [msg, code].filter(Boolean).join(' ')
    if (/error sending/i.test(raw) || /smtp|magic link/i.test(raw)) {
      return `Email could not be sent. Check that your Resend sender + verified recipient are correct and Custom SMTP is saved.`
    }
    return friendly(raw || JSON.stringify(obj))
  }
  return friendly(String(e))
}

/** Handle a throwaway fetch failure from the Supabase SDK. */
export function fetchErrorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (msg === 'Failed to fetch' || /network|fetch|connection|resolve/i.test(msg)) {
    return 'Could not reach the server. Check your connection, and make sure the project is not paused.'
  }
  return friendly(msg)
}

/** Exchange an emailed code for a real, persisted session. */
export async function verifyEmailOtp(
  email: string,
  code: string,
): Promise<{ ok: true; userId: string; email: string } | { ok: false; error: string }> {
  const sb = getSupabase()
  const trimmed = email.trim().toLowerCase()
  const { data, error } = await sb.auth.verifyOtp({
    type: 'email',
    email: trimmed,
    token: code.trim(),
  })
  if (error || !data.user) {
    return { ok: false, error: friendly(error?.message ?? 'Could not verify that code.') }
  }
  return { ok: true, userId: data.user.id, email: data.user.email ?? trimmed }
}

// ── Session / auth-state ─────────────────────────────────────
export async function getSessionUser() {
  const sb = getSupabase()
  const { data } = await sb.auth.getUser()
  return data?.user ?? null
}

export function onAuthStateChange(cb: (event: string) => void) {
  const sb = getSupabase()
  const { data } = sb.auth.onAuthStateChange((_event, session) => {
    cb(session ? 'SIGNED_IN' : 'SIGNED_OUT')
  })
  return () => data.subscription.unsubscribe()
}

export async function signOut(): Promise<void> {
  const sb = getSupabase()
  await sb.auth.signOut()
}

// ── Email + password (optional; you can stay passwordless) ───
export async function signInWithPassword(email: string, password: string) {
  const sb = getSupabase()
  const { data, error } = await sb.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  })
  if (error) return { ok: false, error: friendly(error.message) } as const
  return { ok: true, userId: data.user.id, email: data.user.email ?? email } as const
}

export async function changePassword(next: string) {
  const sb = getSupabase()
  const { error } = await sb.auth.updateUser({ password: next })
  return error ? { ok: false, error: friendly(error.message) } : { ok: true } as const
}

// ── TOTP (authenticator app) ─────────────────────────────────
export interface TotpEnrollment {
  factorId: string
  qr: string // data URL (SVG) to render
  secret: string // manual entry fallback
}

/** Start TOTP enrollment. Returns QR + secret; factor is NOT verified yet. */
export async function enrollTotp(): Promise<
  { ok: true; enrollment: TotpEnrollment } | { ok: false; error: string }
> {
  const sb = getSupabase()

  // Clear any UNVERIFIED factor left behind by an abandoned attempt.
  //
  // Supabase keys factors by friendly name, and an enrolment that was
  // started but never confirmed still occupies that slot. The second
  // attempt then failed with:
  //   A factor with the friendly name "" for this user already exists
  // which is both unrecoverable from the UI and meaningless to the user.
  // Verified factors are deliberately left alone: removing one silently
  // would be a downgrade the account holder never asked for.
  try {
    const { data: existing } = await sb.auth.mfa.listFactors()
    const stale = (existing?.all ?? []).filter(
      (f) => f.factor_type === 'totp' && f.status !== 'verified',
    )
    for (const f of stale) {
      await sb.auth.mfa.unenroll({ factorId: f.id }).catch(() => undefined)
    }
  } catch {
    /* listing is best-effort; enrol below will report the real problem */
  }

  // A distinct friendly name per factor, so a future second factor cannot
  // collide with this one either.
  const { data, error } = await sb.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `Synaptix ${new Date().toISOString().slice(0, 16)}`,
  })
  if (error || !data?.totp) {
    return { ok: false, error: friendly(error?.message ?? 'Could not start authenticator setup.') }
  }
  return {
    ok: true,
    enrollment: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret },
  }
}

/** Confirm the scanned/entered code → the factor becomes active. */
export async function verifyTotp(
  factorId: string,
  code: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sb = getSupabase()
  const { error } = await sb.auth.mfa.challengeAndVerify({
    factorId,
    code: code.replace(/\s/g, ''),
  })
  return error ? { ok: false, error: friendly(error.message) } : { ok: true }
}

/**
 * Remove every MFA factor on the account. Used by the prototype reset, which
 * must return a genuinely clean slate: factors live server-side and outlive a
 * localStorage wipe, so without this the next sign-up collided with the
 * authenticator left behind by the previous one.
 */
export async function unenrollAllFactors(): Promise<number> {
  const sb = getSupabase()
  const { data } = await sb.auth.mfa.listFactors()
  const all = data?.all ?? []
  let n = 0
  for (const f of all) {
    const { error } = await sb.auth.mfa.unenroll({ factorId: f.id })
    if (!error) n += 1
  }
  return n
}

/**
 * Erase the signed-in account entirely.
 *
 * Used by the prototype reset. unenrollAllFactors() is not enough on its
 * own: Supabase demands an AAL2 session to remove a VERIFIED factor, and a
 * restored session is AAL1, so every unenrol failed and the authenticator
 * survived the "reset". Demanding a TOTP code in order to discard the
 * account would be circular - the authenticator is the thing being reset.
 *
 * Deleting the auth user cascades through everything, including Supabase's
 * own auth.mfa_factors, and needs no assurance level because the subject
 * and the actor are the same person. See migration 0008.
 */
export async function eraseAccount(): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase()
  const { error } = await sb.rpc('erase_my_account')
  return error ? { ok: false, error: friendly(error.message) } : { ok: true }
}

/** Remove a factor (used to clean up an abandoned, unverified enrolment). */
export async function unenrollTotp(factorId: string): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase()
  const { error } = await sb.auth.mfa.unenroll({ factorId })
  return error ? { ok: false, error: friendly(error.message) } : { ok: true }
}

/** Verified TOTP factors currently on the account (id + friendly name). */
export async function totpFactors(): Promise<{ id: string; createdAt: string }[]> {
  const sb = getSupabase()
  const { data } = await sb.auth.mfa.listFactors()
  return (data?.totp ?? [])
    .filter((f) => f.status === 'verified')
    .map((f) => ({ id: f.id, createdAt: f.created_at }))
}

/** Step-up during login: prompt for a code from an already-enrolled factor. */
export async function signInTotp(code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const sb = getSupabase()
  const { data: factors } = await sb.auth.mfa.listFactors()
  const totp = factors?.totp?.find((f) => f.status === 'verified')
  if (!totp) return { ok: false, error: 'No verified authenticator on this account.' }
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: totp.id, code: code.trim() })
  return error ? { ok: false, error: friendly(error.message) } : { ok: true }
}

export async function listTotpFactors(): Promise<string[]> {
  const sb = getSupabase()
  const { data } = await sb.auth.mfa.listFactors()
  return (data?.totp ?? []).filter((f) => f.status === 'verified').map((f) => f.id)
}

/** Current assurance level (aal1 = password/OTP, aal2 = MFA step-up). */
export async function currentAal(): Promise<1 | 2> {
  const sb = getSupabase()
  const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel()
  return data?.currentLevel === 'aal2' ? 2 : 1
}

// ── Reset / recovery ─────────────────────────────────────────
/*
 * Recovery by CODE, not by link.
 *
 * resetPasswordForEmail sends whatever the Supabase "Reset Password"
 * template contains. The default template is a {{ .ConfirmationURL }} link
 * pointing at the project's Site URL - which for this app is nothing at all:
 * Synaptix is an installed APK whose WebView loads from https://localhost, so
 * a tapped link opens a browser on localhost and dies there. A working link
 * would need a registered domain plus an Android App Link intent filter, and
 * the domain is the same blocker that put passkeys out of scope.
 *
 * The template is set to {{ .Token }} instead, so the email carries a
 * six-digit code, and verifyOtp with type 'recovery' exchanges that code for
 * a session. Same mechanism as sign-in, nothing to host, works on any
 * device. See docs/PASSWORD-RECOVERY.md.
 */
export async function sendPasswordReset(email: string) {
  const sb = getSupabase()
  const { error } = await sb.auth.resetPasswordForEmail(email.trim().toLowerCase())
  return error ? { ok: false, error: friendly(error.message) } : { ok: true } as const
}

/** Exchanges the emailed recovery code for a session that may set a password. */
export async function verifyRecoveryCode(email: string, code: string) {
  const sb = getSupabase()
  const { error } = await sb.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: code.replace(/\D/g, ''),
    type: 'recovery',
  })
  return error ? { ok: false, error: friendly(error.message) } : { ok: true } as const
}

// Keep Supabase error strings readable for the user.
function friendly(msg: string): string {
  if (!msg || !msg.trim()) return ''
  if (/friendly name .* already exists/i.test(msg)) {
    return 'A previous authenticator setup was left half-finished. Close this and try again.'
  }
  if (/aal2|assurance level/i.test(msg)) {
    return 'That change needs a code from your authenticator app first.'
  }
  if (/invalid login credentials/i.test(msg)) return 'Incorrect email or code. Please try again.'
  if (/email.*rate limit|rate limit.*email|sms.*rate limit|over the email|too many emails/i.test(msg)) {
    return 'Too many emails sent recently. Wait an hour, or connect a custom SMTP provider.'
  }
  if (/rate limit/i.test(msg)) return 'Too many attempts. Wait a minute and try again.'
  if (/expired/i.test(msg)) return 'That code has expired. Request a new one.'
  if (/already been used/i.test(msg)) return 'That code has already been used. Request a new one.'
  if (/token has expired/i.test(msg)) return 'That code has expired. Request a new one.'
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first.'
  // Network-level failures — the SDK surfaces these as "Failed to fetch".
  if (msg === 'Failed to fetch' || /network|fetch|connection|resolve|timeout/i.test(msg)) {
    return 'Could not reach the server. Check your internet, and confirm the phone can open the project URL.'
  }
  return msg
}
