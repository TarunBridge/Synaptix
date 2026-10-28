// ─────────────────────────────────────────────────────────────
// Backend adapter that hydrates the app's local store from Supabase.
//
// The UI reads/writes the store (AppState). In Supabase mode all real
// auth + profile data lives server-side; this module maps a Supabase
// session + rows back into the store shape the screens already use, and
// pushes account creation to Supabase. In demo mode it is never called.
// ─────────────────────────────────────────────────────────────

import { getSupabase } from '../supabase'
import { store, deviceLabel, seedHealth, seedTraining } from '../store'
import { generateRecoveryCodes } from '../crypto'
import type {
  IdentityRecord, ProfessionalIdentity, Session, MfaMethod,
  Role, VerificationStatus, ExperienceProfile,
} from '../types'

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

  store.set((s) => ({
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
        recoveryCodes: generateRecoveryCodes(), // demo-only; real recovery lives server-side
      },
      createdAt: now,
      emailVerifiedAt: user.user.email_confirmed_at ? now : undefined,
      phoneVerifiedAt: user.user.phone ? now : undefined,
    },
    identity: identity as IdentityRecord,
    professional: pro,
    sessions: [session],
    // Illustrative clinical/training content. The real vault is stage 3
    // (health.lab_panels etc. are created and RLS-guarded in 0001, but
    // nothing writes to them yet). Without this the Home tab renders empty
    // in Supabase mode, which reads as a broken app rather than an empty
    // one. Seeded only when there is nothing there, so a later real fetch
    // is never overwritten.
    health: s.health && s.health.labs.length ? s.health : seedHealth(),
    training: experience === 'MEDICAL_TRAINEE'
      ? (s.training && s.training.sessions.length
          ? s.training
          : seedTraining((identity.displayName || 'trainee').toLowerCase().replace(/\s+/g, '')))
      : { identity: null, sessions: [] },
    authenticated: true,
    onboardingComplete: true,
  }))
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
