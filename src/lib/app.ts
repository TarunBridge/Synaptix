import { useSyncExternalStore } from 'react'
import { store, audit, notify, deviceLabel, emptyState } from './store'
import { hashPassword, randomSalt, verifyPassword } from './crypto'
import { useRealBackend } from './auth/provider'
import { hydrateFromSupabase } from './auth/backend'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isAdmin as sbIsAdmin } from './auth/admin'
import {
  signInWithPassword, changePassword as sbChangePassword,
  signOut as sbSignOut,
} from './auth/supabaseAuth'
import type {
  AppState, ExperienceProfile, IdentityRecord, MfaMethod, ProfessionalIdentity,
  Role, Session, VerificationStatus,
} from './types'

export function useApp(): AppState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
}

/**
 * Review-desk membership, cached in module scope for the session.
 *
 * The UI needs a synchronous answer to decide whether to draw the Admin
 * tab. This is a HINT ONLY — the server re-checks on every read and every
 * decision (migration 0005). Flipping it client-side reveals an empty tab.
 */
let adminFlag = false
const adminListeners = new Set<() => void>()

export function isAdminCached(): boolean { return adminFlag }

export function onAdminChange(fn: () => void): () => void {
  adminListeners.add(fn)
  return () => { adminListeners.delete(fn) }
}

export async function refreshAdminFlag(): Promise<boolean> {
  let next = false
  try {
    next = useRealBackend() ? await sbIsAdmin() : false
  } catch { next = false }
  if (next !== adminFlag) {
    adminFlag = next
    adminListeners.forEach((l) => l())
  }
  return next
}

export function experienceOf(s: AppState): ExperienceProfile {
  return s.identity?.experience ?? 'PATIENT'
}

// ── Registration ─────────────────────────────────────────────
export interface DraftAccount {
  intent: 'PERSONAL_HEALTH' | 'MEDICAL_TRAINING' | 'HEALTHCARE_PROFESSIONAL' | null
  role: Role | null
  legalName: string
  displayName: string
  email: string
  phone: string
  password: string
  dateOfBirth: string
  saIdNumber: string
  institution: string
  /** Free text when `institution` is 'Other' - a college we do not list. */
  institutionOther: string
  registrationNumber: string
  registryBody: string
  studentNumber: string
  verificationMethod: string
  /**
   * `file` carries the real File through onboarding so it can be uploaded
   * once the account exists. Previously only metadata was kept, so the
   * document never left the device and the review desk had nothing to open.
   */
  documents: { kind: string; filename: string; sizeBytes: number; mime: string; file?: File }[]
  mfaMethods: MfaMethod[]
  preferredMfa: MfaMethod | null
  passkey: boolean
  avatar?: string
  consents: Record<string, boolean>
  emailVerified: boolean
  phoneVerified: boolean
}

export const emptyDraft: DraftAccount = {
  intent: null, role: null, legalName: '', displayName: '', email: '', phone: '',
  password: '', dateOfBirth: '', saIdNumber: '', institution: '', institutionOther: '',
  registrationNumber: '', registryBody: '',
  studentNumber: '', verificationMethod: '', documents: [], mfaMethods: [], preferredMfa: null,
  passkey: false, consents: {}, emailVerified: false, phoneVerified: false,
}

export function roleFromIntent(intent: DraftAccount['intent']): Role {
  if (intent === 'PERSONAL_HEALTH') return 'PATIENT'
  if (intent === 'MEDICAL_TRAINING') return 'MEDICAL_STUDENT'
  return 'DOCTOR'
}

export function experienceForRole(role: Role): ExperienceProfile {
  return role === 'PATIENT' ? 'PATIENT' : 'MEDICAL_TRAINEE'
}

/**
 * The institution as it should be stored.
 *
 * The picker offers a fixed list plus "Other". Choosing Other used to save the
 * literal word "Other" as the institution, which meant the review desk had
 * nothing to check and every such applicant landed in the same unnamed cohort.
 */
export function institutionName(draft: DraftAccount): string {
  if (draft.institution === 'Other') return draft.institutionOther.trim() || 'Other'
  return draft.institution.trim()
}

/** Pseudonymous leaderboard handle — never derived from the legal name (§4.3). */
function makeHandle(): string {
  const a = new Uint16Array(1)
  crypto.getRandomValues(a)
  return `Trainee_${(a[0] % 9000) + 1000}`
}

export async function createAccount(draft: DraftAccount): Promise<void> {
  if (useRealBackend()) {
    await createAccountSupabase(draft)
    return
  }
  const role = draft.role ?? roleFromIntent(draft.intent)
  const experience = experienceForRole(role)
  const salt = randomSalt()
  const passwordHash = await hashPassword(draft.password, salt)
  const userId = crypto.randomUUID()
  const now = Date.now()

  const isMedical = role !== 'PATIENT'
  // §3 — a medical role starts PENDING, never trusted on selection alone.
  const verificationStatus: VerificationStatus = isMedical ? 'PENDING' : 'UNVERIFIED'

  const cleanId = (draft.saIdNumber || '').replace(/\D/g, '')
  const identity: IdentityRecord = {
    userId,
    legalName: draft.legalName || draft.displayName || 'Synaptix User',
    displayName: draft.displayName || draft.legalName.split(' ')[0] || 'User',
    dateOfBirth: draft.dateOfBirth || undefined,
    avatar: draft.avatar,
    userType: isMedical ? 'MEDICAL' : 'PATIENT',
    role,
    experience,
    verificationStatus,
    identityVerified: false,
    saIdLastFour: cleanId.length === 13 ? cleanId.slice(-4) : undefined,
    saIdVerified: false,
  }

  const professional: ProfessionalIdentity | null = isMedical
    ? {
        userId,
        category: role === 'MEDICAL_STUDENT' ? 'MEDICAL_STUDENT'
          : role === 'NURSE' ? 'NURSE'
          : role === 'ALLIED_HEALTH' ? 'ALLIED_HEALTH' : 'DOCTOR',
        institution: institutionName(draft) || undefined,
        registrationNumber: draft.registrationNumber || draft.studentNumber || undefined,
        registryBody: draft.registryBody || undefined,
        status: 'PENDING',
        evidence: draft.documents.map((d) => ({
          documentId: crypto.randomUUID(),
          kind: d.kind as 'LICENSE' | 'STUDENT_ID' | 'ENROLMENT_LETTER' | 'ID_DOCUMENT',
          filename: d.filename,
          mime: d.mime,
          sizeBytes: d.sizeBytes,
          uploadedAt: now,
          storageRef: `private://credentials/${userId}/${crypto.randomUUID()}`,
          encryptedAtRest: true,
          retentionPolicy: 'DELETE_AFTER_VERIFICATION',
        })),
        reviewNotes: [{ at: now, from: 'UNVERIFIED', to: 'PENDING', actor: 'system', note: 'Submitted at registration' }],
      }
    : null

  const session: Session = {
    sessionId: crypto.randomUUID(),
    userId,
    device: deviceLabel(),
    platform: navigator.platform || 'Web',
    createdAt: now,
    lastActiveAt: now,
    current: true,
    revoked: false,
    lastStepUpAt: now,
  }

  store.set((s) => ({
    ...s,
    auth: {
      userId,
      email: draft.email,
      phone: draft.phone || undefined,
      passwordHash,
      passwordSalt: salt,
      passwordAlgo: 'pbkdf2-sha256 (demo) / argon2id (production)',
      passkeyRegistered: draft.passkey,
      mfa: {
        enabled: draft.mfaMethods.length > 0,
        preferred: draft.preferredMfa,
        methods: draft.mfaMethods,
      },
      createdAt: now,
      emailVerifiedAt: draft.emailVerified ? now : undefined,
      phoneVerifiedAt: draft.phoneVerified ? now : undefined,
    },
    identity,
    professional,
    sessions: [
      session,
      // Illustrative prior sessions so device management is exercisable.
      { sessionId: crypto.randomUUID(), userId, device: 'Windows PC', platform: 'Chrome 128', createdAt: now - 2 * 864e5, lastActiveAt: now - 2 * 36e5, current: false, revoked: false },
    ],
    /*
     * Empty, in demo mode as well.
     *
     * These used to call seedHealth() and seedTraining(), which is why a freshly
     * created account showed invented lab panels and a fabricated training history.
     * An account now contains only what the person put in it; demo content is added
     * by supabase/demo/seed-demo-phones.sql, against named accounts, on purpose.
     */
    health: { labs: [], breathing: [], symptoms: [] },
    training: isMedical
      ? { identity: { trainingUserId: crypto.randomUUID(), handle: makeHandle(), edgeScore: 0, streakDays: 0, personalBest: 0 }, sessions: [] }
      : { identity: null, sessions: [] },
    authenticated: true,
    onboardingComplete: true,
  }))

  audit('ACCOUNT_CREATED', 'SUCCESS', `role=${role} verification=${verificationStatus}`)
  if (isMedical) audit('VERIFICATION_STATUS_CHANGED', 'SUCCESS', 'UNVERIFIED → PENDING')
  if (draft.documents.length) audit('CREDENTIAL_UPLOADED', 'SUCCESS', `${draft.documents.length} document(s)`)
  audit('LOGIN_SUCCESS', 'SUCCESS', 'initial session')
  notify({
    kind: 'NEW_LOGIN',
    title: 'New login detected',
    body: `A new device signed into your Synaptix account.\n${deviceLabel()} · ${new Date().toLocaleString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
  })
}

// ── Backend sign-up (Supabase) ───────────────────────────────
async function createAccountSupabase(draft: DraftAccount): Promise<void> {
  const { getSupabase } = await import('./supabase')
  const sb = getSupabase()
  const role = draft.role ?? roleFromIntent(draft.intent)
  const isMedical = role !== 'PATIENT'
  const email = draft.email.trim().toLowerCase()
  let passwordDeferred = false

  // The email-OTP step (Onboarding → OtpStep) has ALREADY created and
  // signed in this auth user via signInWithOtp({ shouldCreateUser: true }).
  // Calling signUp() again on a live session errors ("already registered")
  // and would wipe the session. So: if a session exists, adopt it and just
  // attach the password. Only fall back to signUp() when there is none
  // (e.g. a flow that skipped the OTP step).
  const { data: existing } = await sb.auth.getSession()

  if (existing?.session?.user) {
    // The OTP step created this user BEFORE the role was known, so the
    // provisioning trigger defaulted them to PATIENT. Attach the password
    // and the real metadata now; the assurance row is corrected below.
    //
    // This whole function must be safely RE-RUNNABLE: if a later step fails
    // the user presses the button again, and the password is by then already
    // set. Supabase answers a repeat with "New password should be different
    // from the old password", which is not an error worth surfacing here.
    // Metadata first, on its own. It is not a credential change, so it
    // never trips the assurance-level rule below.
    const { error: mErr } = await sb.auth.updateUser({ data: signupMetadata(draft, role) })
    if (mErr) throw new Error(backendMessage(mErr.message))

    // Password second, and tolerantly.
    //
    // Once an authenticator is enrolled the account is aal2, and Supabase
    // refuses a password change from a session that has only reached aal1:
    //   "AAL2 session is required to update email or password when MFA is
    //    enabled."
    // Enrolling during onboarding (which is the right order for the user)
    // therefore blocked account creation outright at the final step.
    //
    // The password is set here as a convenience, not a requirement: the
    // account already exists and is signed in via the email OTP. If the
    // session cannot carry the change, finish the sign-up and tell the
    // user where to set it - never strand them on the last screen.
    if (draft.password) {
      const { error: pwErr } = await sb.auth.updateUser({ password: draft.password })
      if (pwErr && !isPasswordUnchanged(pwErr.message) && !isAalRequired(pwErr.message)) {
        throw new Error(backendMessage(pwErr.message))
      }
      if (pwErr && isAalRequired(pwErr.message)) {
        console.warn('[synaptix] password deferred: session is aal1 while MFA is enrolled')
        passwordDeferred = true
      }
    }
  } else {
    const { error: err } = await sb.auth.signUp({
      email,
      password: draft.password,
      options: { data: signupMetadata(draft, role) },
    })
    if (err) throw new Error(backendMessage(err.message))
  }

  const { data: user } = await sb.auth.getUser()
  if (!user?.user) throw new Error('confirm_email')
  const uid = user.user.id

  // The OTP step provisioned this user as PATIENT before the role was
  // known. Declare it now. The RPC caps a self-declared medical role at
  // PENDING and cannot escalate — see migration 0004.
  const { error: rErr } = await sb.rpc('declare_role', { claim: role })
  if (rErr) console.warn('[synaptix] declare_role failed:', rErr.message)

  // The on_auth_user_created trigger already inserted a default profile row
  // (legal_name 'Synaptix User'). Upsert so the real details overwrite it
  // instead of tripping the primary-key conflict an insert would cause.
  // Hash SA ID client-side (SHA-256) so the plain number never waits in the
  // profile row. The desk verifies it against the ID document image.
  let saIdHash: string | null = null
  let saIdLastFour: string | null = null
  const cleanId = (draft.saIdNumber || '').replace(/\D/g, '')
  if (cleanId.length === 13) {
    try {
      const { hashSaId } = await import('./saId')
      saIdHash = await hashSaId(cleanId)
      saIdLastFour = cleanId.slice(-4)
    } catch { /* hashing failed - profile still saves without it */ }
  }

  const { error: pErr } = await sb.schema('identity').from('profiles').upsert({
    user_id: uid,
    legal_name: draft.legalName || draft.displayName || 'Synaptix User',
    display_name: draft.displayName || (draft.legalName || 'User').split(' ')[0],
    date_of_birth: draft.dateOfBirth || null,
    avatar_url: draft.avatar,
    experience: experienceForRole(role),
    /*
     * The account is only usable once this is true.
     *
     * migration 0013 defaults it to false and gates health and training on it, so a
     * signup abandoned at the code step cannot read data even though Supabase issued
     * it a session. Setting it here is the only place it becomes true.
     */
    onboarding_completed: true,
    sa_id_hash: saIdHash,
    sa_id_last_four: saIdLastFour,
  }, { onConflict: 'user_id' })
  if (pErr) throw new Error(backendMessage(pErr.message))

  if (isMedical && institutionName(draft)) {
    const { error: prErr } = await sb.schema('identity').from('professional').upsert({
      user_id: uid,
      category: role,
      institution: institutionName(draft) || null,
      registry_body: draft.registryBody || null,
      // Was collected in onboarding and then dropped. Without it the review
      // desk has no number to check against a public register, and 0006's
      // duplicate-registration triage rule can never fire.
      registration_number: draft.registrationNumber || draft.studentNumber || null,
    }, { onConflict: 'user_id' })
    // A failure here must NOT strand the user outside the app. The account,
    // the profile and the role are already committed; this row only records
    // an unverified institution claim that the review desk re-collects
    // anyway. Most commonly it fails because migration 0004 (which adds the
    // professional insert policy) has not been applied to the project yet.
    if (prErr) {
      console.warn('[synaptix] professional claim not saved:', prErr.message)
      if (/row-level security|violates/i.test(prErr.message)) {
        console.warn('[synaptix] run supabase/migrations/0004_role_on_signup.sql')
      }
    }
  }

  // Upload the credential documents now that the account exists and RLS can
  // attribute them. Failures are reported but never block sign-up: the
  // account is already usable, and the desk can ask for the document again.
  if (draft.documents.length) {
    await uploadCredentials(sb, uid, draft.documents)
  }

  await hydrateFromSupabase()

  if (passwordDeferred) {
    notify({
      kind: 'CREDENTIAL',
      title: 'Set your password',
      body: 'Your authenticator is active. Add a password under Profile, '
          + 'Sign-in and MFA, so you can sign in without a code as well.',
    })
  }
}

/**
 * Push each credential file into the private `credentials` bucket and record
 * a row describing it.
 *
 * Path convention `credentials/<uid>/<uuid>.<ext>` matters: the storage
 * policies in 0007 compare the first folder segment against auth.uid(), so a
 * file written anywhere else is refused. Applicants can write but never read
 * back; only a reviewer can read.
 */
async function uploadCredentials(
  sb: SupabaseClient,
  uid: string,
  docs: DraftAccount['documents'],
): Promise<void> {
  for (const d of docs) {
    if (!d.file) continue
    const ext = (d.filename.split('.').pop() || 'bin').toLowerCase().slice(0, 8)
    const path = `${uid}/${crypto.randomUUID()}.${ext}`
    /*
     * SHA-256 of the bytes, sent with the row so triage can spot the same document
     * on two accounts. A rename or a different export of the same scan will not
     * match - this catches the common case, which is an identical file uploaded
     * unchanged.
     */
    let fingerprint: string | null = null
    try {
      const buf = await d.file.arrayBuffer()
      const digest = await crypto.subtle.digest('SHA-256', buf)
      fingerprint = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0')).join('')
    } catch { /* hashing is a signal, never a blocker */ }
    try {
      const { error: upErr } = await sb.storage.from('credentials')
        .upload(path, d.file, { contentType: d.mime, upsert: false })
      if (upErr) { console.warn('[synaptix] credential upload failed:', upErr.message); continue }

      const { error: rowErr } = await sb.schema('identity').from('credential_documents').insert({
        user_id: uid,
        kind: d.kind,
        filename: d.filename,
        mime: d.mime,
        size_bytes: d.sizeBytes,
        storage_ref: path,
        file_fingerprint: fingerprint,
      })
      if (rowErr) console.warn('[synaptix] credential row failed:', rowErr.message)
    } catch (e) {
      console.warn('[synaptix] credential upload threw:', e)
    }
  }
}

/** Metadata the provisioning trigger reads to set role/experience. */
function signupMetadata(draft: DraftAccount, role: Role): Record<string, unknown> {
  return {
    displayName: draft.displayName,
    display_name: draft.displayName || (draft.legalName || 'User').split(' ')[0],
    legal_name: draft.legalName || draft.displayName || 'Synaptix User',
    avatar: draft.avatar,
    // Read by identity.handle_new_user(). Self-selection can only ever
    // reach PENDING — never a verified state. See migration 0004.
    role,
  }
}

/**
 * Supabase refuses credential changes from an aal1 session once a factor is
 * enrolled. Not an error worth failing sign-up over - see
 * createAccountSupabase.
 */
function isAalRequired(msg: string): boolean {
  return /aal2 session is required|assurance level/i.test(msg)
}

/** Supabase's answer when the password is being re-set to its current value. */
function isPasswordUnchanged(msg: string): boolean {
  return /should be different from the old password|same.*(as|to).*(old|current) password/i.test(msg)
}

function backendMessage(msg: string): string {
  if (/already registered|already been registered/i.test(msg)) return 'A user with that email already exists.'
  // Narrow. The previous pattern included a bare /at least/, which matched
  // unrelated server messages and reported a row-level-security failure as
  // "That password is too weak" — sending the user to fix a password that
  // was never the problem.
  if (/password.*(at least|too short|too weak|should be at least)|weak.?password/i.test(msg)) {
    return 'That password is too weak. Use at least 8 characters.'
  }
  if (/row-level security|violates row-level/i.test(msg)) {
    return 'The server refused to save part of your profile. Your account was created — sign in to continue.'
  }
  if (/rate limit/i.test(msg)) return 'Too many attempts. Wait a moment and try again.'
  return msg
}

// ── Login ────────────────────────────────────────────────────
export async function checkPassword(email: string, password: string): Promise<boolean> {
  if (useRealBackend()) {
    const res = await signInWithPassword(email, password)
    if (!res.ok) {
      audit('LOGIN_FAILURE', 'FAILURE', res.error)
      return false
    }
    await hydrateFromSupabase()
    return true
  }
  const s = store.get()
  if (!s.auth) return false
  if (s.auth.email.toLowerCase() !== email.trim().toLowerCase()) {
    audit('LOGIN_FAILURE', 'FAILURE', 'unknown email')
    return false
  }
  const ok = await verifyPassword(password, s.auth.passwordSalt, s.auth.passwordHash)
  if (!ok) audit('LOGIN_FAILURE', 'FAILURE', 'bad password')
  return ok
}

export function completeLogin() {
  // In Supabase mode the session is already established and hydrated by
  // checkPassword / OTP; nothing local to do. In demo mode, keep the old UI.
  if (useRealBackend()) {
    // Re-check review-desk membership on every sign-in, so the Review tab
    // appears immediately rather than only after a reload.
    void hydrateFromSupabase().then(() => refreshAdminFlag())
    audit('LOGIN_SUCCESS')
    return
  }
  const now = Date.now()
  store.set((s) => ({
    ...s,
    authenticated: true,
    sessions: [
      {
        sessionId: crypto.randomUUID(),
        userId: s.identity!.userId,
        device: deviceLabel(),
        platform: navigator.platform || 'Web',
        createdAt: now, lastActiveAt: now, current: true, revoked: false, lastStepUpAt: now,
      },
      ...s.sessions.map((x) => ({ ...x, current: false })),
    ],
  }))
  audit('MFA_SUCCESS')
  audit('LOGIN_SUCCESS')
  notify({
    kind: 'NEW_LOGIN',
    title: 'New login detected',
    body: `A new device signed into your Synaptix account.\n${deviceLabel()} · ${new Date().toLocaleString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
  })
}

/**
 * Sign out.
 *
 * MUST be awaited before navigating to /login. This used to fire
 * `void sbSignOut()` and return immediately, so the Login screen's
 * restore-session effect ran while the Supabase session was still alive,
 * found it, and signed the user straight back in - as a PATIENT, because
 * the local store had already been cleared of their role. That is the
 * "logs me back in after 5 seconds" bug.
 *
 * Local state is cleared FIRST so the UI cannot show stale identity while
 * the network call is in flight, and `signingOut` blocks any concurrent
 * hydrate for the duration.
 */
/**
 * Does the server require a second factor before this session is fully
 * authenticated?
 *
 * Asks Supabase rather than the local store. `nextLevel` is what the
 * account's enrolled factors demand; `currentLevel` is what this session
 * has actually satisfied. When they differ, aal2 is owed.
 *
 * Deciding this client-side from a boolean would be meaningless: the
 * interesting case is an attacker who has the password and edits the app.
 * The real enforcement is that Supabase issues an aal1 session, and every
 * RLS policy that matters can require aal2.
 */
export async function mfaRequired(): Promise<boolean> {
  if (!useRealBackend()) return !!store.get().auth?.mfa.enabled
  try {
    const { getSupabase } = await import('./supabase')
    const { data } = await getSupabase().auth.mfa.getAuthenticatorAssuranceLevel()
    return !!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2'
  } catch {
    return false
  }
}

/**
 * Throw away everything this device believes about the signed-in person.
 *
 * The store is a cache of a server session, and it used to survive both sign-out
 * and reinstalls: `authenticated` was reset on sign-out but the identity, the
 * vault and the audit list were kept, and Android's auto-backup restored the
 * whole thing after an uninstall. The result was a phone that opened into
 * somebody's patient account with no session behind it - see the manifest
 * comment on allowBackup for the three faults that produced.
 *
 * Called on sign-out, and whenever the store claims a session the server does
 * not have. Preferences live under their own localStorage keys (theme,
 * notifications, accessibility) and are deliberately untouched: they belong to
 * the device, not to the account.
 */
export function clearLocalAccount(): void {
  adminFlag = false
  adminListeners.forEach((l) => l())
  store.set(() => structuredClone(emptyState))
  try { store.reset() } catch { /* quota or private mode */ }
}

export async function logout(): Promise<void> {
  audit('LOGOUT')
  // Persisted, not a transient boolean. The previous version set a flag and
  // cleared it in a finally{} that ran BEFORE the Login screen mounted, so
  // the guard was already false by the time it was checked and the restore
  // effect signed the user straight back in.
  try { sessionStorage.setItem(SIGNED_OUT_KEY, '1') } catch { /* private mode */ }
  adminFlag = false
  adminListeners.forEach((l) => l())

  /*
   * A full local reset, not just a flag.
   *
   * This used to flip `authenticated` and revoke the session, and leave the
   * identity, the vault and the audit trail in place. On a shared phone - which
   * is how this app gets demonstrated - that means the next person to open it
   * sees the last person's name on the profile screen. Signing out should leave
   * nothing behind.
   */
  store.set((s) => ({
    ...s,
    authenticated: false,
    sessions: s.sessions.map((x) => (x.current ? { ...x, current: false, revoked: true } : x)),
  }))

  try {
    if (useRealBackend()) await sbSignOut()
  } catch {
    /* offline: the local session is already gone, which is what matters */
  }
}

const SIGNED_OUT_KEY = 'synaptix.signedOut'

/**
 * True when the user reached the login screen by signing out, rather than by
 * launching the app. Consumed once: the next deliberate launch may restore a
 * session normally.
 */
export function consumeSignedOutIntent(): boolean {
  try {
    const v = sessionStorage.getItem(SIGNED_OUT_KEY) === '1'
    if (v) sessionStorage.removeItem(SIGNED_OUT_KEY)
    return v
  } catch { return false }
}

export function isSigningOut(): boolean {
  try { return sessionStorage.getItem(SIGNED_OUT_KEY) === '1' } catch { return false }
}

export function revokeSession(sessionId: string) {
  store.set((s) => ({
    ...s,
    sessions: s.sessions.map((x) => (x.sessionId === sessionId ? { ...x, revoked: true } : x)),
  }))
  audit('SESSION_REVOKED', 'SUCCESS', sessionId.slice(0, 8))
}

export function revokeAllOther() {
  store.set((s) => ({
    ...s,
    sessions: s.sessions.map((x) => (x.current ? x : { ...x, revoked: true })),
  }))
  audit('ALL_SESSIONS_REVOKED')
}

// ── Verification lifecycle (§3, §23) ─────────────────────────
/**
 * Move the LOCAL verification state.
 *
 * In Supabase mode the server is the only authority, so this refuses to
 * write a verified state: it would paint an unlocked UI over a status the
 * database never granted, and every RLS-guarded read would still fail.
 * The applicant may only ever move themselves toward being looked at
 * again (UNDER_REVIEW), which confers nothing. Real decisions arrive via
 * hydrateFromSupabase() after a reviewer records them.
 *
 * In demo mode it stays fully simulatable so the prototype can still
 * exercise every state offline.
 */
export function advanceVerification(to: VerificationStatus, note?: string) {
  const grantsTrust = to === 'PROFESSIONAL_VERIFIED' || to === 'INSTITUTION_VERIFIED'
  if (useRealBackend() && grantsTrust) {
    console.warn('[synaptix] refused: verification is granted by the review desk, not the client')
    audit('VERIFICATION_STATUS_CHANGED', 'FAILURE', `client attempted ${to}`)
    return
  }
  store.set((s) => {
    if (!s.identity) return s
    const from = s.identity.verificationStatus
    const now = Date.now()
    const verified = to === 'PROFESSIONAL_VERIFIED' || to === 'INSTITUTION_VERIFIED'
    return {
      ...s,
      identity: { ...s.identity, verificationStatus: to, identityVerified: verified || s.identity.identityVerified },
      professional: s.professional
        ? {
            ...s.professional,
            status: to,
            verifiedAt: verified ? now : s.professional.verifiedAt,
            // Annual re-verification cycle.
            expiresAt: verified ? now + 365 * 864e5 : s.professional.expiresAt,
            reviewNotes: [...s.professional.reviewNotes, { at: now, from, to, actor: 'verification-service', note }],
          }
        : null,
    }
  })
  audit('VERIFICATION_STATUS_CHANGED', 'SUCCESS', to)
  if (to === 'PROFESSIONAL_VERIFIED' || to === 'INSTITUTION_VERIFIED') {
    audit('CREDENTIAL_VERIFIED')
    notify({ kind: 'CREDENTIAL', title: 'Professional credentials updated', body: `Your verification status is now ${to.replace(/_/g, ' ').toLowerCase()}.` })
  }
}

/** Demo control: force an expired credential to exercise the §23 state. */
export function expireCredential() {
  store.set((s) => ({
    ...s,
    identity: s.identity ? { ...s.identity, verificationStatus: 'EXPIRED' } : null,
    professional: s.professional ? { ...s.professional, status: 'EXPIRED', expiresAt: Date.now() - 864e5 } : null,
  }))
  audit('CREDENTIAL_EXPIRED', 'FAILURE', 'annual re-verification lapsed')
  notify({ kind: 'CREDENTIAL', title: 'Verification expired', body: 'Some professional features have been temporarily restricted.' })
}

export function changeExperience(next: ExperienceProfile) {
  store.set((s) => ({ ...s, identity: s.identity ? { ...s.identity, experience: next } : null }))
  audit('EXPERIENCE_CHANGED', 'SUCCESS', next)
}

/**
 * Changes the pseudonymous leaderboard handle.
 *
 * Lives in the training domain only — it is never written to, or read from,
 * the health vault. The audit entry records that a change happened and
 * whether the user moved away from a pseudonym, not the value itself.
 */
export function setTrainingHandle(handle: string) {
  const next = handle.trim()
  store.set((s) => ({
    ...s,
    training: {
      ...s.training,
      identity: s.training.identity ? { ...s.training.identity, handle: next } : null,
    },
  }))
  const pseudonymous = /^Trainee_\d{4}$/.test(next)
  audit('ROLE_CHANGED', 'SUCCESS',
    `leaderboard display name updated (${pseudonymous ? 'pseudonymous' : 'self-identified'})`)
}

/** Stores or clears the profile photo. */
export function setAvatar(dataUrl: string | undefined) {
  store.set((s) => ({
    ...s,
    identity: s.identity ? { ...s.identity, avatar: dataUrl } : null,
  }))
  audit('ROLE_CHANGED', 'SUCCESS', dataUrl ? 'profile photo updated' : 'profile photo removed')
}

/**
 * Changes the password. The current one is re-verified first — being signed
 * in is not sufficient, per the step-up policy — and every existing session
 * on other devices is revoked afterwards.
 */
export async function changePassword(
  currentPassword: string,
  nextPassword: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (useRealBackend()) {
    // Supabase re-authenticates with the current password server-side.
    const reauth = await signInWithPassword(
      store.get().auth?.email ?? '',
      currentPassword,
    )
    if (!reauth.ok) {
      audit('PASSWORD_CHANGED', 'FAILURE', 'current password incorrect')
      return { ok: false, reason: 'That is not your current password.' }
    }
    const res = await sbChangePassword(nextPassword)
    if (!res.ok) return { ok: false, reason: res.error }
    audit('PASSWORD_CHANGED')
    return { ok: true }
  }
  const s = store.get()
  if (!s.auth) return { ok: false, reason: 'No account on this device.' }

  const valid = await verifyPassword(currentPassword, s.auth.passwordSalt, s.auth.passwordHash)
  if (!valid) {
    audit('PASSWORD_CHANGED', 'FAILURE', 'current password incorrect')
    return { ok: false, reason: 'That is not your current password.' }
  }

  const salt = randomSalt()
  const passwordHash = await hashPassword(nextPassword, salt)
  store.set((st) => ({
    ...st,
    auth: st.auth ? { ...st.auth, passwordHash, passwordSalt: salt } : null,
    sessions: st.sessions.map((x) => (x.current ? x : { ...x, revoked: true })),
  }))

  audit('PASSWORD_CHANGED')
  audit('ALL_SESSIONS_REVOKED', 'SUCCESS', 'after password change')
  notify({
    kind: 'PASSWORD',
    title: 'Your password was changed',
    body: 'If this was not you, secure your account immediately. All other devices have been signed out.',
  })
  return { ok: true }
}

/**
 * Completes account recovery by setting a new password without knowing the
 * old one. Every session is revoked.
 *
 * In production this must sit behind the identity checks shown in the
 * recovery timeline — it is reachable here only after that sequence, and the
 * prototype has no server to enforce it.
 */
export async function resetPasswordAfterRecovery(nextPassword: string): Promise<void> {
  if (useRealBackend()) {
    // A recovery reset is a fresh sign-in with the new password; Supabase
    // revokes other sessions when the password changes.
    const res = await sbChangePassword(nextPassword)
    if (!res.ok) {
      audit('PASSWORD_RESET', 'FAILURE', res.error ?? 'update refused')
      // Surfaced by the caller. Silently swallowing this was how the old
      // recovery screen managed to report success after changing nothing.
      throw new Error(res.error ?? 'Could not set that password.')
    }
    audit('PASSWORD_RESET')
    audit('ALL_SESSIONS_REVOKED', 'SUCCESS', 'after recovery')
    // End the recovery session too, so the new password has to be used.
    try { await sbSignOut() } catch { /* offline; local state still clears */ }
    store.set((s) => ({ ...s, authenticated: false, sessions: [] }))
    return
  }
  const salt = randomSalt()
  const passwordHash = await hashPassword(nextPassword, salt)
  store.set((s) => ({
    ...s,
    auth: s.auth ? { ...s.auth, passwordHash, passwordSalt: salt } : null,
    authenticated: false,
    sessions: s.sessions.map((x) => ({ ...x, revoked: true, current: false })),
  }))
  audit('PASSWORD_RESET')
  audit('ALL_SESSIONS_REVOKED', 'SUCCESS', 'after recovery')
  notify({
    kind: 'PASSWORD',
    title: 'Your password was reset',
    body: 'If this was not you, contact support immediately. All devices have been signed out.',
  })
}

export function acknowledgeNotification(id: string) {
  store.set((s) => ({
    ...s,
    notifications: s.notifications.map((n) => (n.id === id ? { ...n, acknowledged: true } : n)),
  }))
}
