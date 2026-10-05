// ─────────────────────────────────────────────────────────────
// Password + OTP cryptography (§8, §9, §10)
//
// PRODUCTION NOTE ─────────────────────────────────────────────
// This prototype derives keys with PBKDF2-SHA256 because it is the
// only KDF exposed by the browser's WebCrypto API. Per OWASP, the
// production server MUST use Argon2id (m=19MiB, t=2, p=1) with a
// unique 16-byte salt per credential, executed server-side only.
// Hashing must NEVER happen in the client in production; it is done
// here purely so the demo has no plaintext password anywhere.
// ─────────────────────────────────────────────────────────────

const enc = new TextEncoder()

export const PASSWORD_ALGO = 'pbkdf2-sha256$210000 (demo — production: argon2id)'
const ITERATIONS = 210_000

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function randomSalt(bytes = 16): string {
  const a = new Uint8Array(bytes)
  crypto.getRandomValues(a)
  return toHex(a.buffer)
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  )
  return `$pbkdf2-sha256$i=${ITERATIONS}$${salt}$${toHex(bits)}`
}

/** Constant-time-ish comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function verifyPassword(
  password: string,
  salt: string,
  stored: string,
): Promise<boolean> {
  return safeEqual(await hashPassword(password, salt), stored)
}

// ── Password strength ────────────────────────────────────────
export interface Strength {
  score: 0 | 1 | 2 | 3 | 4
  label: string
  failures: string[]
  /**
   * Whether this password may actually be used.
   *
   * The score alone is not a gate. It is a 0-4 bar derived from six
   * criteria, so a password missing ONE of them still scores 3 - and
   * length was one of the six. An eleven character password with upper,
   * lower, digit, symbol and nothing common therefore scored 3 and every
   * screen let it through, despite "At least 12 characters" sitting in
   * the failure list underneath. Length is a floor, not a contributor.
   */
  acceptable: boolean
}

/** Below this, nothing else about the password matters. */
export const PASSWORD_MIN_LENGTH = 12

const COMMON = ['password', '12345678', 'qwerty', 'letmein', 'synaptix', 'welcome']

export function scorePassword(pw: string): Strength {
  const failures: string[] = []
  // Two of the six criteria are hard floors rather than contributors:
  // a short password and a password containing a known-common string are
  // refused outright, whatever else they satisfy.
  const tooShort = pw.length < PASSWORD_MIN_LENGTH
  const common = COMMON.some((c) => pw.toLowerCase().includes(c))
  if (pw.length < PASSWORD_MIN_LENGTH) failures.push(`At least ${PASSWORD_MIN_LENGTH} characters`)
  if (!/[a-z]/.test(pw)) failures.push('A lowercase letter')
  if (!/[A-Z]/.test(pw)) failures.push('An uppercase letter')
  if (!/[0-9]/.test(pw)) failures.push('A number')
  if (!/[^A-Za-z0-9]/.test(pw)) failures.push('A symbol')
  if (COMMON.some((c) => pw.toLowerCase().includes(c))) failures.push('Not a common password')
  const passed = 6 - failures.length
  const score = Math.max(0, Math.min(4, passed - 2)) as Strength['score']
  const label = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'][score]
  return {
    score,
    label,
    failures,
    acceptable: !tooShort && !common && score >= 3,
  }
}

// ── OTP (§10) ────────────────────────────────────────────────
// Short TTL · single use · attempt limits · resend limits ·
// cryptographically secure generation · invalidated on success ·
// never logged in plaintext.

export const OTP_TTL_MS = 5 * 60 * 1000
export const OTP_MAX_ATTEMPTS = 5
export const OTP_MAX_RESENDS = 3
export const OTP_RESEND_COOLDOWN_MS = 30 * 1000

export interface OtpChallenge {
  challengeId: string
  /** Hashed. A production server stores only this, never the code. */
  codeHash: string
  salt: string
  channel: 'EMAIL' | 'SMS' | 'AUTHENTICATOR'
  destination: string
  issuedAt: number
  expiresAt: number
  attempts: number
  resends: number
  consumed: boolean
  /** Demo affordance only — a real deployment never returns this. */
  devCode: string
}

export function generateOtpCode(digits = 6): string {
  const max = 10 ** digits
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return String(a[0] % max).padStart(digits, '0')
}

export async function issueOtp(
  channel: OtpChallenge['channel'],
  destination: string,
  previous?: OtpChallenge,
): Promise<OtpChallenge> {
  const code = generateOtpCode()
  const salt = randomSalt(8)
  const now = Date.now()
  return {
    challengeId: crypto.randomUUID(),
    codeHash: await hashPassword(code, salt),
    salt,
    channel,
    destination,
    issuedAt: now,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    resends: previous ? previous.resends + 1 : 0,
    consumed: false,
    devCode: code,
  }
}

export type OtpResult =
  | { ok: true }
  | { ok: false; reason: 'EXPIRED' | 'CONSUMED' | 'LOCKED' | 'MISMATCH'; remaining: number }

export async function validateOtp(ch: OtpChallenge, input: string): Promise<OtpResult> {
  if (ch.consumed) return { ok: false, reason: 'CONSUMED', remaining: 0 }
  if (Date.now() > ch.expiresAt) return { ok: false, reason: 'EXPIRED', remaining: 0 }
  if (ch.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, reason: 'LOCKED', remaining: 0 }
  ch.attempts += 1
  const match = await verifyPassword(input.trim(), ch.salt, ch.codeHash)
  if (match) {
    ch.consumed = true // invalidate immediately
    return { ok: true }
  }
  return { ok: false, reason: 'MISMATCH', remaining: OTP_MAX_ATTEMPTS - ch.attempts }
}

export function generateRecoveryCodes(n = 8): string[] {
  return Array.from({ length: n }, () => {
    const a = new Uint8Array(5)
    crypto.getRandomValues(a)
    const s = toHex(a.buffer).toUpperCase()
    return `${s.slice(0, 5)}-${s.slice(5, 10)}`
  })
}

/** Masks a credential number for display (§22). */
export function maskCredential(value?: string): string {
  if (!value) return '—'
  const tail = value.slice(-4)
  return `${'•'.repeat(Math.max(4, value.length - 4))}${tail}`
}
