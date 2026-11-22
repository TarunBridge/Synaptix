// ─────────────────────────────────────────────────────────────
// Synaptix — Domain Types
// Logical separation of data domains (see §12 Database Architecture)
// ─────────────────────────────────────────────────────────────

export type UserType = 'PATIENT' | 'MEDICAL' | 'ADMIN'

export type Role =
  | 'PATIENT'
  | 'MEDICAL_STUDENT'
  | 'DOCTOR'
  | 'NURSE'
  | 'ALLIED_HEALTH'
  | 'SYNAPTIX_ADMIN'

export type VerificationStatus =
  | 'UNVERIFIED'
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'INFO_REQUIRED'
  | 'INSTITUTION_VERIFIED'
  | 'PROFESSIONAL_VERIFIED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'EXPIRED'

/** The persistent experience profile chosen at onboarding (§1). */
export type ExperienceProfile = 'PATIENT' | 'MEDICAL_TRAINEE'

// ── AUTH DATABASE ────────────────────────────────────────────
export interface AuthAccount {
  userId: string
  email: string
  phone?: string
  /** PBKDF2-SHA256 derived key. Never the plaintext. */
  passwordHash: string
  passwordSalt: string
  passwordAlgo: string
  passkeyRegistered: boolean
  mfa: MfaConfig
  createdAt: number
  emailVerifiedAt?: number
  phoneVerifiedAt?: number
}

export interface MfaConfig {
  enabled: boolean
  preferred: MfaMethod | null
  methods: MfaMethod[]
  /*
   * recoveryCodes used to live here: eight strings generated on the device at
   * every sign-in, rendered on Security with the promise "each one works once".
   * Nothing ever stored them and nothing ever checked one, so they were
   * decoration that answered a panel question badly.
   *
   * Recovery is the emailed six-digit code, exchanged through Supabase, plus an
   * administrator for a lost authenticator. There is deliberately no
   * self-service bypass of the second factor.
   */
}

export type MfaMethod = 'PASSKEY' | 'AUTHENTICATOR' | 'EMAIL_OTP' | 'SMS_OTP'

export interface Session {
  sessionId: string
  userId: string
  device: string
  platform: string
  createdAt: number
  lastActiveAt: number
  current: boolean
  revoked: boolean
  /** Step-up auth timestamp — sensitive ops require a fresh one (§17). */
  lastStepUpAt?: number
}

// ── IDENTITY DATABASE ────────────────────────────────────────
export interface IdentityRecord {
  userId: string
  legalName: string
  displayName: string
  /** Down-scaled JPEG data URL. Personal data — see Account.tsx. */
  avatar?: string
  dateOfBirth?: string
  userType: UserType
  role: Role
  experience: ExperienceProfile
  verificationStatus: VerificationStatus
  identityVerified: boolean
  /** Last four of SA ID for masked display. Full ID stored only as hash. */
  saIdLastFour?: string
  saIdVerified?: boolean
}

export interface ProfessionalIdentity {
  userId: string
  category: 'MEDICAL_STUDENT' | 'DOCTOR' | 'NURSE' | 'ALLIED_HEALTH'
  institution?: string
  /** Stored masked in the UI — never render in full (§22). */
  registrationNumber?: string
  registryBody?: string
  verifiedAt?: number
  expiresAt?: number
  status: VerificationStatus
  evidence: CredentialDocument[]
  reviewNotes: ReviewEvent[]
}

export interface CredentialDocument {
  documentId: string
  kind: 'LICENSE' | 'STUDENT_ID' | 'ENROLMENT_LETTER' | 'ID_DOCUMENT'
  filename: string
  mime: string
  sizeBytes: number
  uploadedAt: number
  /** Private object storage pointer. No public URL is ever issued. */
  storageRef: string
  encryptedAtRest: true
  extracted?: Record<string, string>
  retentionPolicy: 'DELETE_AFTER_VERIFICATION' | 'RETAIN_PER_LEGAL_HOLD'
}

export interface ReviewEvent {
  at: number
  from: VerificationStatus
  to: VerificationStatus
  actor: string
  note?: string
}

// ── HEALTH VAULT ─────────────────────────────────────────────
export interface LabPanel {
  panelId: string
  name: string
  collectedAt: number
  reviewedAt?: number
  analytes: Analyte[]
}

export interface Analyte {
  name: string
  value: number
  unit: string
  refLow: number
  refHigh: number
  /** Interpretive, not diagnostic. */
  note?: string
}

export interface BreathingRecord {
  recordId: string
  recordedAt: number
  durationSec: number
  breathsPerMin: number
  regularity: number // 0..1
  patternLabel: 'Typical pattern' | 'Slightly irregular' | 'Worth repeating'
}

export interface SymptomEntry {
  entryId: string
  createdAt: number
  symptoms: string[]
  onset: 'JUST_NOW' | 'TODAY' | 'FEW_DAYS' | 'LONGER'
  intensity: number
  freeText?: string
  safetyGate: SafetyGateResult
  outcome?: 'REASSURED' | 'ESCALATED' | 'ABANDONED'
  resolvedWithoutEscalation?: boolean
}

export interface SafetyGateResult {
  triggered: boolean
  reasons: string[]
  severity: 'NONE' | 'MONITOR' | 'URGENT'
}

// ── TRAINING DATA (separate identity domain, §4 privacy) ─────
export interface TrainingIdentity {
  trainingUserId: string
  /** Pseudonymous handle shown on leaderboards. Never the legal name. */
  handle: string
  cohort?: string
  edgeScore: number
  streakDays: number
  personalBest: number
}

export interface TrainingSession {
  sessionId: string
  trainingUserId: string
  exerciseId: string
  startedAt: number
  completedAt?: number
  level: number
  /** Difficulty this run was taken at; the coaching note quotes it back. */
  difficulty?: 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert'
  layersCleared: number
  metrics: TrainingMetrics
  edgeDelta: number
  breakdown: { label: string; value: number }[]
}

export interface TrainingMetrics {
  stability: number
  accuracy: number
  control: number
  consistency: number
  precision: number
  tremorHz: number
  corrections: number
  pathDeviation: number
}

export interface Exercise {
  exerciseId: string
  name: string
  blurb: string
  minutes: number
  skills: string[]
  levels: number
  layers: number
}

export interface LeaderboardRow {
  rank: number
  handle: string
  edgeScore: number
  isYou: boolean
}

// ── AUDIT ────────────────────────────────────────────────────
export type AuditEvent =
  | 'LOGIN_SUCCESS' | 'LOGIN_FAILURE' | 'LOGOUT'
  | 'MFA_CHALLENGE' | 'MFA_SUCCESS' | 'MFA_FAILURE' | 'MFA_DISABLED' | 'MFA_ENABLED'
  | 'OTP_ISSUED' | 'OTP_VALIDATED' | 'OTP_EXPIRED' | 'OTP_LOCKED'
  | 'PASSWORD_CHANGED' | 'PASSWORD_RESET'
  | 'STEP_UP_REQUIRED' | 'STEP_UP_SUCCESS' | 'STEP_UP_FAILURE'
  | 'ACCOUNT_CREATED' | 'ROLE_CHANGED' | 'EXPERIENCE_CHANGED'
  | 'HEALTH_RECORD_VIEW' | 'LAB_RESULT_VIEW' | 'BREATHING_VIEW'
  | 'SYMPTOM_SUBMITTED' | 'SAFETY_GATE_TRIGGERED' | 'REASSURANCE_DELIVERED'
  | 'REASSURANCE_COOLDOWN_SHOWN'
  | 'CREDENTIAL_UPLOADED' | 'CREDENTIAL_VERIFIED' | 'CREDENTIAL_EXPIRED'
  | 'CREDENTIAL_VIEWED'
  /** A reviewer ran the on-device document reader. Recorded because it is a */
  /** machine reading an identity document, and that should leave a trace.     */
  | 'DOCUMENT_OCR_RUN'
  | 'VERIFICATION_STATUS_CHANGED'
  | 'DATA_EXPORTED' | 'ACCOUNT_DELETED'
  | 'SESSION_REVOKED' | 'ALL_SESSIONS_REVOKED'
  | 'TRAINING_SESSION_COMPLETED' | 'LEADERBOARD_VIEW'
  | 'ACCESS_DENIED'

export interface AuditRecord {
  id: string
  userId: string
  event: AuditEvent
  at: number
  device: string
  result: 'SUCCESS' | 'FAILURE' | 'DENIED'
  detail?: string
}

export interface SecurityNotification {
  id: string
  at: number
  title: string
  body: string
  acknowledged: boolean
  kind: 'NEW_LOGIN' | 'PASSWORD' | 'MFA' | 'CREDENTIAL'
}

// ── ROOT STATE ───────────────────────────────────────────────
export interface AppState {
  auth: AuthAccount | null
  identity: IdentityRecord | null
  professional: ProfessionalIdentity | null
  sessions: Session[]
  health: {
    labs: LabPanel[]
    breathing: BreathingRecord[]
    symptoms: SymptomEntry[]
  }
  training: {
    identity: TrainingIdentity | null
    sessions: TrainingSession[]
  }
  audit: AuditRecord[]
  notifications: SecurityNotification[]
  authenticated: boolean
  onboardingComplete: boolean
}
