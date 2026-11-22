// ─────────────────────────────────────────────────────────────
// RBAC / ABAC policy (§16)
// Enforced in the data-access layer, not merely hidden in the UI.
// In production this exact policy table lives server-side; the client
// copy exists only to pre-empt the UI, never to grant access.
// ─────────────────────────────────────────────────────────────

import type { Role, VerificationStatus } from './types'

export type Permission =
  | 'health:read:own'
  | 'health:write:own'
  | 'health:read:authorised_patients'
  | 'health:read:any'
  | 'training:read:own'
  | 'training:write:own'
  | 'leaderboard:read:cohort'
  | 'profile:read:own'
  | 'credentials:manage:own'
  | 'admin:users'
  | 'admin:verification'
  | 'admin:security_monitoring'
  | 'data:export:own'

const MATRIX: Record<Role, Permission[]> = {
  PATIENT: [
    'health:read:own',
    'health:write:own',
    'training:read:own',
    'training:write:own',
    'profile:read:own',
    'data:export:own',
  ],
  MEDICAL_STUDENT: [
    'training:read:own',
    'training:write:own',
    'leaderboard:read:cohort',
    'profile:read:own',
    'credentials:manage:own',
    'health:read:own',
    'health:write:own',
    'data:export:own',
  ],
  DOCTOR: [
    'training:read:own',
    'training:write:own',
    'leaderboard:read:cohort',
    'profile:read:own',
    'credentials:manage:own',
    'health:read:own',
    'health:write:own',
    'health:read:authorised_patients',
    'data:export:own',
  ],
  NURSE: [
    'training:read:own',
    'training:write:own',
    'leaderboard:read:cohort',
    'profile:read:own',
    'credentials:manage:own',
    'health:read:own',
    'health:write:own',
    'health:read:authorised_patients',
    'data:export:own',
  ],
  ALLIED_HEALTH: [
    'training:read:own',
    'training:write:own',
    'profile:read:own',
    'credentials:manage:own',
    'health:read:own',
    'health:write:own',
    'data:export:own',
  ],
  // An administrator does NOT get raw health data by virtue of being admin.
  SYNAPTIX_ADMIN: [
    'profile:read:own',
    'admin:users',
    'admin:verification',
    'admin:security_monitoring',
  ],
}

/** Permissions gated behind a completed professional verification. */
const REQUIRES_VERIFICATION: Permission[] = ['health:read:authorised_patients']

const VERIFIED: VerificationStatus[] = ['PROFESSIONAL_VERIFIED', 'INSTITUTION_VERIFIED']

export function can(
  role: Role | undefined,
  status: VerificationStatus | undefined,
  perm: Permission,
): boolean {
  if (!role) return false
  if (status === 'SUSPENDED' || status === 'REJECTED') {
    return perm === 'profile:read:own'
  }
  if (!MATRIX[role]?.includes(perm)) return false
  if (REQUIRES_VERIFICATION.includes(perm) && !VERIFIED.includes(status ?? 'UNVERIFIED')) {
    return false
  }
  return true
}

/** Features unlocked only once verification completes (§3). */
export function professionalFeaturesUnlocked(status?: VerificationStatus): boolean {
  return VERIFIED.includes(status ?? 'UNVERIFIED')
}

/**
 * May this account supervise other people's training runs?
 *
 * The client copy of a rule that lives in SQL: migration 0015 defines
 * training.is_supervisor() with exactly these two conditions, and every
 * supervisor RPC re-checks it. This exists so the doctor does not see a tab
 * that will refuse to load, not to grant anything - a patient who flipped
 * this to true in a patched build would get an empty screen and an error.
 *
 * Note the asymmetry with health:read:authorised_patients, which NURSE also
 * holds. There is no patient data on this path at all, so the narrower rule
 * costs nothing and keeps the doctor's role visibly distinct in the demo.
 */
export function canSupervise(
  role: Role | undefined,
  status: VerificationStatus | undefined,
): boolean {
  if (role !== 'DOCTOR') return false
  if (status === 'SUSPENDED' || status === 'REJECTED' || status === 'EXPIRED') return false
  return VERIFIED.includes(status ?? 'UNVERIFIED')
}

/** What a supervisor still needs before their tools unlock, for the banner. */
export function supervisorBlockedReason(
  role: Role | undefined,
  status: VerificationStatus | undefined,
): string | null {
  if (canSupervise(role, status)) return null
  if (role !== 'DOCTOR') return 'Supervisor tools belong to doctor accounts.'
  if (status === 'SUSPENDED') return 'This account is suspended.'
  if (status === 'REJECTED') return 'This practice application was rejected.'
  if (status === 'EXPIRED') return 'Registration has expired and needs renewing.'
  if (status === 'INFO_REQUIRED') return 'The review desk needs more information before this unlocks.'
  return 'Supervisor tools unlock once the review desk verifies your practice registration.'
}

// ── Step-up authentication (§17) ─────────────────────────────
export const SENSITIVE_OPERATIONS = {
  EXPORT_HEALTH_DATA: 'Export my health data',
  CHANGE_EMAIL: 'Change email address',
  CHANGE_PHONE: 'Change phone number',
  CHANGE_PASSWORD: 'Change password',
  DISABLE_MFA: 'Disable multi-factor authentication',
  DELETE_ACCOUNT: 'Delete account',
  VIEW_CREDENTIAL_DOC: 'View professional document',
  CHANGE_ROLE: 'Change professional role',
  CHANGE_EXPERIENCE: 'Change experience profile',
} as const

export type SensitiveOperation = keyof typeof SENSITIVE_OPERATIONS

/** A step-up is valid for 5 minutes. */
export const STEP_UP_TTL_MS = 5 * 60 * 1000

export function stepUpValid(lastStepUpAt?: number): boolean {
  return !!lastStepUpAt && Date.now() - lastStepUpAt < STEP_UP_TTL_MS
}

// ── Session policy (§18) ─────────────────────────────────────
export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000
export const IDLE_TIMEOUT_MS = 20 * 60 * 1000
export const REFRESH_TOKEN_TTL_MS = 14 * 864e5
