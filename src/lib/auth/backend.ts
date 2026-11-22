// ─────────────────────────────────────────────────────────────
// Backend adapter that hydrates the app's local store from Supabase.
//
// The UI reads/writes the store (AppState). In Supabase mode all real
// auth + profile data lives server-side; this module maps a Supabase
// session + rows back into the store shape the screens already use, and
// pushes account creation to Supabase. In demo mode it is never called.
// ─────────────────────────────────────────────────────────────

import { getSupabase } from '../supabase'
import { store, deviceLabel } from '../store'
import type {
  AppState, IdentityRecord, ProfessionalIdentity, Session, MfaMethod,
  Role, VerificationStatus, ExperienceProfile, TrainingIdentity, TrainingSession,
} from '../types'
import { ensureTrainingIdentity, fetchMyRuns, myStandingScore } from './trainingBoard'
import { fetchHealthVault, type HealthVault } from './healthVault'

export interface BackendProfile {
  userId: string
  email: string
  phone?: string
  displayName: string
  legalName: string
  dateOfBirth?: string
  avatarUrl?: string
  role: Role
  experience: ExperienceProfile
  verificationStatus: VerificationStatus
  identityVerified: boolean
  userType: 'PATIENT' | 'MEDICAL' | 'ADMIN'
  professional?: {
    category: Role
    institution?: string
    registryBody?: string
    status: VerificationStatus
    verifiedAt?: string
    expiresAt?: string
  }
  mfaMethods: MfaMethod[]
  preferredMfa: MfaMethod | null
  passkeyRegistered: boolean
}

/**
 * The patient's vault, from the server.
 *
 * The vault screens read the local store and nothing ever fetched
 * health.lab_panels, so a result that lived in Postgres appeared nowhere on the
 * phone and a seeded account opened on an empty vault. Migration 0017 adds the
 * RPC this reads.
 *
 * The merge is deliberate rather than "the server wins":
 *
 *   labs       server only. A result arrives from a laboratory; the app has no
 *              way to create one, so a local list would be a stale copy.
 *   breathing  merged. The breathing exercise writes a recording on the device
 *              and nothing uploads it, so those rows exist only here.
 *   symptoms   merged. Same reason - a check-in is written to the store when the
 *              person finishes the Neutralizer. Server rows are new rows, not
 *              updates of local ones, so a union by id is correct.
 *
 * Failure is contained: the caller keeps whatever it already had locally, which
 * is the pre-existing behaviour rather than a regression.
 */
async function loadVault(local: AppState['health']): Promise<HealthVault> {
  let remote: HealthVault = { labs: [], breathing: [], symptoms: [] }
  try {
    remote = await fetchHealthVault(50)
  } catch {
    return local
  }

  const breathingByKey = new Map<string, (typeof local.breathing)[number]>()
  for (const b of local.breathing) breathingByKey.set(String(b.recordedAt), b)
  for (const b of remote.breathing) breathingByKey.set(String(b.recordedAt), b)

  const symptomsById = new Map<string, (typeof local.symptoms)[number]>()
  for (const s of local.symptoms) symptomsById.set(s.entryId, s)
  for (const s of remote.symptoms) symptomsById.set(s.entryId, s)

  return {
    labs: remote.labs.length > 0 ? remote.labs : local.labs,
    breathing: [...breathingByKey.values()].sort((a, b) => b.recordedAt - a.recordedAt),
    symptoms: [...symptomsById.values()].sort((a, b) => b.createdAt - a.createdAt),
  }
}

/**
 * A trainee's own history, from the server.
 *
 * The client used to keep training entirely local: each run was posted with
 * submitSession, and nothing read the runs back. So on a fresh install the Edge
 * Score on the home screen and in Scores was 0 while the leaderboard showed the
 * real number, the score breakdown had no runs to break down, and a reinstall
 * erased a term of training. A seeded account - which is the whole point of
 * seeding one - showed nothing at all.
 *
 * This reads the account's own rows, which RLS scopes to it, and maps them into
 * the shape the screens already use. Two derived figures, both documented
 * because they are interpretations rather than stored facts:
 *
 *   edgeDelta  the difference between this run's score and the previous one,
 *              floored at 0. The database keeps the rolling mean, not the gain
 *              per run, so "what this added" has to be reconstructed from
 *              consecutive runs.
 *   level      the difficulty tier, since a level is not stored server-side.
 *
 * Failure is silent: if the read fails the account keeps whatever it already
 * had locally, which is the pre-existing behaviour rather than a regression.
 */
async function loadTraining(): Promise<{ identity: TrainingIdentity | null; sessions: TrainingSession[] }> {
  /*
   * Two reads, two try/catch blocks.
   *
   * They used to share one, and that was a fault worth naming: the history read
   * goes through a schema-qualified table call, and when that failed the shared
   * catch returned an empty result - which discarded the Edge Score that had
   * already been fetched successfully. The Train tab then showed 0 while the
   * leaderboard showed the real score, because the board reads the same number
   * through a public RPC. A failure in the run list must never be able to take
   * away the score.
   */

  /* Identity first: standing, then the ensure call as a fallback for a database
   * whose function set predates it. Either way the score lands here. */
  let identity: TrainingIdentity | null = null
  try {
    const standing = await myStandingScore()
    if (standing && standing.handle) {
      identity = {
        trainingUserId: standing.trainingId,
        handle: standing.handle,
        cohort: standing.cohort ?? undefined,
        edgeScore: standing.edgeScore,
        streakDays: 0,
        personalBest: 0,
      }
    }
  } catch { /* fall through to ensure */ }

  if (!identity) {
    try {
      const row = await ensureTrainingIdentity(null)
      if (row) {
        identity = {
          trainingUserId: row.training_id,
          handle: row.handle,
          cohort: row.cohort ?? undefined,
          edgeScore: row.edge_score,
          streakDays: 0,
          personalBest: 0,
        }
      }
    } catch { /* no identity yet: a new trainee */ }
  }

  /* History second, and its failure is contained. */
  let runs: Awaited<ReturnType<typeof fetchMyRuns>> = []
  try {
    runs = await fetchMyRuns(20)
  } catch { /* the score above still stands */ }

  const LEVEL: Record<string, number> = { Beginner: 1, Intermediate: 2, Advanced: 3, Expert: 4 }

  // Newest first, so index 0 is the latest run. The delta looks at the run
  // before it in time, which is index + 1.
  const sessions: TrainingSession[] = runs.map((r, i) => {
    const prev = runs[i + 1]
    const m = r.metrics
    const lvl = LEVEL[r.difficulty] ?? 1
    return {
      sessionId: r.id,
      trainingUserId: identity?.trainingUserId ?? '',
      exerciseId: r.exercise,
      startedAt: r.startedAt,
      completedAt: r.startedAt + r.durationMs,
      level: lvl,
      difficulty: (['Beginner', 'Intermediate', 'Advanced', 'Expert'] as const)[lvl - 1],
      layersCleared: r.layersCleared,
      metrics: {
        stability: m.stability ?? 0,
        accuracy: m.accuracy ?? 0,
        control: m.control ?? 0,
        consistency: m.consistency ?? 0,
        precision: m.precision ?? 0,
        tremorHz: m.tremorHz ?? 0,
        corrections: m.corrections ?? 0,
        pathDeviation: m.pathDeviation ?? 0,
      },
      edgeDelta: prev ? Math.max(0, r.score - prev.score) : 0,
      breakdown: [],
    }
  })

  /* Streak, counted the way the home screen counts it: consecutive days with a
   * run, ending today or yesterday, so a gap of more than one day ends it. */
  if (identity) {
    const days = new Set(sessions.map((x) => new Date(x.startedAt).toDateString()))
    let streak = 0
    const cursor = new Date()
    if (!days.has(cursor.toDateString())) cursor.setDate(cursor.getDate() - 1)
    while (days.has(cursor.toDateString())) {
      streak += 1
      cursor.setDate(cursor.getDate() - 1)
    }
    identity = {
      ...identity,
      streakDays: streak,
      personalBest: Math.round(Math.max(0, ...sessions.map((x) => x.metrics.precision))),
    }
  }

  return { identity, sessions }
}

/**
 * Load the signed-in user's profile + assurance + professional rows from
 * Supabase and write them into the local store so the existing screens
 * render without any UI changes.
 */
export async function hydrateFromSupabase(): Promise<boolean> {
  const sb = getSupabase()
  const { data: user } = await sb.auth.getUser()
  if (!user?.user) return false

  const uid = user.user.id
  const email = user.user.email ?? ''
  const phone = user.user.phone ?? undefined

  // RLS-scoped reads — the anon/authenticated role only sees its own rows.
  const { data: profile } = await sb
    .schema('identity').from('profiles')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle()
  const { data: assurance } = await sb
    .schema('identity').from('assurance')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle()
  const { data: professional } = await sb
    .schema('identity').from('professional')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle()

  const mfaMethods = await loadMfaMethods()

  const role: Role = (assurance?.role as Role) ?? 'PATIENT'
  // assurance.experience is authoritative (0004). profiles.experience is
  // the fallback for rows provisioned before that migration.
  const experience: ExperienceProfile =
    (assurance?.experience as ExperienceProfile) ??
    (profile?.experience as ExperienceProfile) ??
    (role === 'PATIENT' ? 'PATIENT' : 'MEDICAL_TRAINEE')

  const identity: IdentityRecord = {
    userId: uid,
    legalName: profile?.legal_name ?? user.user.user_metadata?.displayName ?? 'Synaptix User',
    displayName: profile?.display_name ?? user.user.user_metadata?.displayName ?? 'User',
    dateOfBirth: profile?.date_of_birth ?? undefined,
    avatar: profile?.avatar_url ?? (user.user.user_metadata?.avatar as string | undefined),
    userType: (assurance?.user_type as IdentityRecord['userType']) ?? 'PATIENT',
    role,
    experience,
    verificationStatus:
      (assurance?.verification_status as VerificationStatus) ?? (role === 'PATIENT' ? 'UNVERIFIED' : 'PENDING'),
    identityVerified: assurance?.identity_verified ?? false,
    saIdLastFour: profile?.sa_id_last_four ?? undefined,
    saIdVerified: profile?.sa_id_verified ?? undefined,
  }

  const pro: ProfessionalIdentity | null = professional
    ? {
        userId: uid,
        category: (professional.category as ProfessionalIdentity['category']) ?? role,
        institution: professional.institution ?? undefined,
        registrationNumber: professional.registration_number ?? undefined,
        registryBody: professional.registry_body ?? undefined,
        status: (professional.status as VerificationStatus) ?? 'PENDING',
        evidence: [],
        reviewNotes: [],
        verifiedAt: professional.verified_at ? new Date(professional.verified_at).getTime() : undefined,
        expiresAt: professional.expires_at ? new Date(professional.expires_at).getTime() : undefined,
      }
    : null

  const now = Date.now()
  const session: Session = {
    sessionId: user.user.updated_at ?? String(now),
    userId: uid,
    device: deviceLabel(),
    platform: navigator.platform || 'Web',
    createdAt: now,
    lastActiveAt: now,
    current: true,
    revoked: false,
    lastStepUpAt: now,
  }

  /*
   * Training history, for a trainee only.
   *
   * Read before the store is written so the first paint already has it: a
   * trainee whose Edge Score arrived a second late was a trainee who saw 0.
   */
  const training = experience === 'MEDICAL_TRAINEE'
    ? await loadTraining()
    : { identity: null, sessions: [] }

  /*
   * Whose data is on this device already?
   *
   * Declared here rather than inside the store updater because both the vault
   * read below and the merge decision need it.
   */
  const previousUserId = store.get().identity?.userId

  /* The vault, for anybody who has one. Read before the store is written so the
   * first paint already has it. */
  const vault = await loadVault(
    previousUserId === uid
      ? store.get().health
      : { labs: [], breathing: [], symptoms: [] },
  )

  store.set((s) => {
    const sameUser = s.identity?.userId === uid
    return {
      ...s,
      auth: {
        userId: uid,
        email,
        phone,
        passwordHash: '',
        passwordSalt: '',
        passwordAlgo: 'supabase (argon2 / bcrypt on server)',
        passkeyRegistered: mfaMethods.includes('PASSKEY'),
        mfa: {
          enabled: mfaMethods.length > 0,
          preferred: pickPreferred(mfaMethods),
          methods: mfaMethods,
        },
        createdAt: now,
        emailVerifiedAt: user.user.email_confirmed_at ? now : undefined,
        phoneVerifiedAt: user.user.phone ? now : undefined,
      },
      identity: identity as IdentityRecord,
      professional: pro,
      sessions: [session],
      /*
       * A new account starts empty. Every account starts empty.
       *
       * These two lines used to fall back to seedHealth() and seedTraining(), so any
       * sign-in without stored data was handed invented lab panels and a fabricated
       * training history - which is why a brand-new account, or one re-created after a
       * deletion, showed results and sessions nobody had entered. Worse, it made the
       * app's own claim about the health vault untrue: the data was demo content
       * presented as the person's own.
       *
       * Real data arrives only from the database: laboratory results pushed against the
       * account's ID, and training sessions the person actually submits. Anything
       * pre-populated comes from supabase/demo/seed-demo-phones.sql, which is run
       * deliberately against named accounts and never by the client.
       *
       * Second half of the same rule: nothing on this device belongs to somebody
       * else. `health` and `training` are the two slices the client still owns -
       * symptom check-ins and breathing recordings are written locally, and the
       * training history is cached for the session - and they were carried straight
       * through on every sign-in (`health: s.health`), so the second account to sign
       * in on a phone inherited the first account's data. Signing out and back in as
       * a different person is an ordinary thing to do when demonstrating an app, and
       * a fresh account has to look fresh. The store is only reused when the user id
       * is the same one, which is the resume case, not the switch case.
       */
      health: vault,
      /*
       * The server is the record; the local list is a cache of it, plus any run
       * finished while offline. When the read succeeded it wins, because it is
       * the copy that survives a reinstall.
       */
      training: training.identity || training.sessions.length > 0
        ? training
        : experience === 'MEDICAL_TRAINEE' && sameUser
          ? s.training
          : { identity: null, sessions: [] },
      authenticated: true,
      /*
       * Taken from the row, never assumed.
       *
       * This was `onboardingComplete: true` for any session at all, which is how an
       * account abandoned at the email-code step could walk into the app: Supabase had
       * issued a session, so the client called the account finished. The database now
       * records whether the flow completed, and this reads it.
       */
      onboardingComplete: profile?.onboarding_completed === true,
    }
  })
  return true
}

function pickPreferred(methods: MfaMethod[]): MfaMethod | null {
  const order: MfaMethod[] = ['PASSKEY', 'AUTHENTICATOR', 'EMAIL_OTP', 'SMS_OTP']
  return order.find((o) => methods.includes(o)) ?? null
}

async function loadMfaMethods(): Promise<MfaMethod[]> {
  const sb = getSupabase()
  const methods: MfaMethod[] = []
  try {
    const { data } = await sb.auth.mfa.listFactors()
    const totp = data?.totp?.filter((f) => f.status === 'verified') ?? []
    if (totp.length > 0) methods.push('AUTHENTICATOR')
  } catch {
    /* MFA not enabled on project yet — ignore */
  }
  return methods
}
