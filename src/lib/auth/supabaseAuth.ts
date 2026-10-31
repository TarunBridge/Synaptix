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
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config'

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

/**
 * What state is this signup address in?
 *
 * The previous implementation asked Supabase directly with
 * `signInWithOtp({ shouldCreateUser: false })`. That was wrong twice over: it *sent a
 * code* every time it checked, and it could not tell a finished account from the
 * provisional row Supabase creates the moment a code is requested. Backing out of the
 * code screen therefore left a row that made the next attempt report "you already have
 * an account" for an account nobody had completed.
 *
 * This now asks the signup-state edge function, which is the only thing with the
 * privileges to look at identity.profiles.onboarding_completed, and which removes a
 * provisional row for the address being asked about so the person can start again.
 *
 *   'exists'  - a finished account holds this address. Offer the sign-in screen.
 *   'deleted' - a provisional row was cleared. Carry on.
 *   'none'    - nothing there. Carry on.
 */
export type SignupState = 'exists' | 'deleted' | 'none'

export async function signupState(email: string): Promise<SignupState> {
  const url = `${SUPABASE_URL}/functions/v1/signup-state`
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // The function is deployed without JWT verification, but the project still
        // expects the public key as an API key.
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    })
    if (!res.ok) {
      console.warn('[synaptix] signup-state returned', res.status)
      return 'none'
    }
    const data = await res.json() as { state?: string }
    if (data.state === 'exists') return 'exists'
    if (data.state === 'deleted') return 'deleted'
    return 'none'
  } catch (e) {
    // Never block a signup because the helper is unreachable. A genuinely new address
    // works either way; an existing one will fail at the code step with a real message.
    console.warn('[synaptix] signup-state unreachable:', e)
    return 'none'
  }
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
    /*
     * Last resort. JSON.stringify({}) is the literal string "{}", which used to be
     * rendered in the error slot under the code boxes - a failure with no
     * explanation, which is worse than a vague one. An object that carries no
     * message, no code and nothing useful is reported as a generic delivery
     * failure that names the likely cause instead.
     */
    const fallback = obj?.status || obj?.statusCode
      ? `The server refused the request (status ${obj.status ?? obj.statusCode}).`
      : 'That did not go through. Please try again, and check the number or address you entered.'
    return friendly(raw || fallback)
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
    return { ok: false, error: friendly(error?.message ?? '') || 'That code was not accepted. Check the number or address and try again.' }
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

  /*
   * Is there actually a session behind this screen?
   *
   * "permission denied for function erase_my_account" is not a missing grant -
   * the grant is in migration 0008. It is what PostgREST says when the request
   * arrives as `anon`, and a request arrives as `anon` when there is no access
   * token, which happens when the app is showing a signed-in screen that the
   * server does not agree with. Checking first turns a raw Postgres sentence
   * into something the person can act on.
   */
  const { data: sess } = await sb.auth.getSession()
  if (!sess?.session) {
    return {
      ok: false,
      error: 'This device is not signed in to the server, so nothing can be deleted from it. Sign out, sign in again, then delete the account.',
    }
  }

  const { error } = await sb.rpc('erase_my_account')
  if (!error) return { ok: true }

  if (/permission denied for function/i.test(error.message)) {
    return {
      ok: false,
      error: 'The database refused the request because this session is anonymous rather than signed in. Sign out, sign in again, then delete the account. Nothing has been removed.',
    }
  }
  return { ok: false, error: friendly(error.message) }
}

/**
 * Is there a session on this device that the server will recognise?
 *
 * Reads the persisted session locally - no network call - so it answers the same
 * way offline, and an offline user is not signed out of their own vault. What it
 * is for is the case that produced three unrelated-looking faults: a restored or
 * stale store claiming somebody is signed in when Supabase holds no session for
 * them. The store is a cache of the session, never the authority.
 */
export async function hasLiveSession(): Promise<boolean> {
  try {
    const sb = getSupabase()
    const { data } = await sb.auth.getSession()
    return !!data?.session?.access_token
  } catch {
    return false
  }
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

// ── Phone verification (SMS OTP) ────────────────────────────
/**
 * Normalise a South African number to E.164.
 *
 * Users type 082 123 4567, +27 82 123 4567 and 2782 123 4567 interchangeably.
 * Supabase (and every SMS provider behind it) expects +27821234567 and silently
 * fails on anything else, which looks like a broken app rather than a typo.
 */
export function toE164(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('27')) return `+${digits}`
  if (digits.startsWith('0')) return `+27${digits.slice(1)}`
  return `+${digits}`
}

/**
 * Step 1: attach a phone number to the signed-in account and text it a code.
 *
 * This uses updateUser rather than signInWithOtp, because during onboarding the
 * account already exists (the email-code step created it) and we are proving a
 * number on that account rather than signing in with it.
 *
 * Requires an SMS provider - or the Send SMS hook in supabase/functions/send-sms -
 * to be configured in the Supabase project. Without one, Supabase answers with
 * "phone provider not configured" and this returns that message verbatim rather
 * than pretending a text was sent.
 */
export async function sendPhoneOtp(rawPhone: string) {
  const sb = getSupabase()
  const phone = toE164(rawPhone)
  if (!/^\+\d{10,15}$/.test(phone)) {
    return { ok: false, error: 'Enter a full mobile number, for example 082 123 4567.' } as const
  }
  const { error } = await sb.auth.updateUser({ phone })
  if (error) {
    const msg = asMessage(error)
    /*
     * An empty body here is the signature of the Phone provider being switched
     * off: GoTrue refuses before it ever generates a code, and answers with a bare
     * 500. Naming that is far more useful than "something went wrong", because it
     * is a two-click fix in the dashboard.
     */
    return {
      ok: false,
      error: msg || 'Supabase would not send a phone code. Turn on Authentication, Providers, Phone in the project, then try again.',
    } as const
  }
  return { ok: true, phone } as const
}

/** Step 2: the six digits from the text. */
export async function verifyPhoneOtp(rawPhone: string, code: string) {
  const sb = getSupabase()
  const phone = toE164(rawPhone)
  const token = code.replace(/\D/g, '')
  if (token.length !== 6) return { ok: false, error: 'Enter the six-digit code from the text.' } as const
  const { error } = await sb.auth.verifyOtp({ phone, token, type: 'phone_change' })
  if (error) {
    const msg = asMessage(error)
    return { ok: false, error: msg || 'That code was not accepted. Request a new one.' } as const
  }
  return { ok: true, phone } as const
}

/** Is a phone attached and confirmed on this account? */
export async function phoneVerified(): Promise<boolean> {
  try {
    const sb = getSupabase()
    const { data } = await sb.auth.getUser()
    return !!data?.user?.phone_confirmed_at
  } catch {
    return false
  }
}

// ── Changing the sign-in email ──────────────────────────────
/**
 * Step 1: ask Supabase to move the account to a new address.
 *
 * Supabase mails a six-digit token to the new address (and, when "Secure email
 * change" is on, a second one to the old address). Nothing changes until the
 * token comes back, so a typo cannot lock anyone out of their own account.
 */
export async function requestEmailChange(next: string) {
  const sb = getSupabase()
  const email = next.trim().toLowerCase()
  const { error } = await sb.auth.updateUser({ email })
  if (error) return { ok: false, error: friendly(error.message) } as const
  return { ok: true, email } as const
}

/** Step 2: exchange the emailed token for the change itself. */
export async function confirmEmailChange(next: string, code: string) {
  const sb = getSupabase()
  const email = next.trim().toLowerCase()
  const token = code.replace(/\D/g, '')
  if (token.length !== 6) return { ok: false, error: 'Enter the six-digit code from that email.' } as const

  const { error } = await sb.auth.verifyOtp({ email, token, type: 'email_change' })
  if (error) return { ok: false, error: friendly(error.message) } as const

  // Re-read the user so the new address is what the app shows immediately.
  await sb.auth.getUser()
  return { ok: true, email } as const
}

/** True once the account's address no longer matches what the session claims. */
export async function pendingEmailChange(): Promise<string | null> {
  try {
    const sb = getSupabase()
    const { data } = await sb.auth.getUser()
    const next = (data?.user as { new_email?: string } | undefined)?.new_email
    return next ?? null
  } catch {
    return null
  }
}

// Keep Supabase error strings readable for the user.
function friendly(msg: string): string {
  if (!msg || !msg.trim()) return ''
  /*
   * GoTrue sometimes answers with an empty JSON body, and supabase-js copies that
   * body into error.message verbatim. So error.message becomes the two characters
   * "{}", which used to be rendered under the code boxes as an error with no
   * explanation. Same for "[object Object]" and "[]". None of these carry
   * information, so treat them as "no message" and let the caller say something
   * useful instead.
   */
  const bare = msg.trim()
  if (bare === '{}' || bare === '[]' || bare === '[object Object]' || bare === 'null' || bare === 'undefined') {
    return ''
  }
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
  if (/phone provider.*(disabled|not enabled)|enable.*phone provider|provider is disabled/i.test(msg)) {
    return 'Phone sign-in is switched off in the Supabase project. Turn on Authentication, Providers, Phone.'
  }
  if (/phone provider|sms provider|no sms|provider.*not.*configured/i.test(msg)) {
    return 'Text messages are not switched on for this project yet. Use the email code for now.'
  }
  if (/sms hook|hook.*(failed|error)|send sms/i.test(msg)) {
    return 'The SMS delivery step refused the message. Check the Supabase function logs for send-sms.'
  }
  if (/phone.*already|already.*registered|already been registered/i.test(msg)) {
    return 'That mobile number is already on another account. Use a different number.'
  }
  if (/invalid.*phone|phone.*invalid/i.test(msg)) {
    return 'That number was not accepted. Use the format 082 123 4567.'
  }
  // Network-level failures — the SDK surfaces these as "Failed to fetch".
  if (msg === 'Failed to fetch' || /network|fetch|connection|resolve|timeout/i.test(msg)) {
    return 'Could not reach the server. Check your internet, and confirm the phone can open the project URL.'
  }
  return msg
}
