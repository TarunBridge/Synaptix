# 03 - Security implementation

Everything here genuinely executes. Nothing is a mock-up of security.

---

## 1. Password storage

`src/lib/crypto.ts`

**No plaintext password exists anywhere in the application** - not in state, not in `localStorage`, not in the store snapshot.

```ts
PBKDF2-SHA256 · 210,000 iterations · 16-byte random salt · 256-bit derived key
stored as: $pbkdf2-sha256$i=210000$<salt>$<hex>
```

Salts come from `crypto.getRandomValues`. Verification re-derives and compares with `safeEqual()`, a length-checked XOR accumulator rather than `===`.

### The production caveat, stated plainly in the source

PBKDF2 is the only KDF the browser exposes. OWASP recommends **Argon2id** (m=19 MiB, t=2, p=1). The file carries this header:

> This prototype derives keys with PBKDF2-SHA256 because it is the only KDF exposed by the browser's WebCrypto API. Per OWASP, the production server MUST use Argon2id with a unique 16-byte salt per credential, executed server-side only. Hashing must NEVER happen in the client in production; it is done here purely so the demo has no plaintext password anywhere.

Client-side hashing is a prototype artefact, not a pattern to carry forward.

### Strength scoring

`scorePassword()` checks length ≥ 12, lower, upper, digit, symbol, and a common-password list; returns 0-4 plus the specific unmet requirements. Registration blocks below 3.

---

## 2. OTP lifecycle

Every OWASP recommendation for one-time codes is implemented.

| Property | Implementation |
| --- | --- |
| Secure generation | `crypto.getRandomValues(Uint32Array)` mod 10⁶ |
| Never stored in plaintext | The challenge holds `codeHash` (PBKDF2 with its own salt) |
| Short TTL | 5 minutes, `OTP_TTL_MS` |
| Single use | `consumed = true` set inside `validateOtp` on success |
| Attempt limit | 5, then `LOCKED` |
| Resend limit | 3, with a 30-second cooldown |
| Invalidate on success | Immediate, before the caller returns |
| No plaintext logging | Audit records the event and channel, never the code |

```ts
export async function validateOtp(ch: OtpChallenge, input: string): Promise<OtpResult> {
  if (ch.consumed)             return { ok: false, reason: 'CONSUMED', remaining: 0 }
  if (Date.now() > ch.expiresAt) return { ok: false, reason: 'EXPIRED',  remaining: 0 }
  if (ch.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, reason: 'LOCKED', remaining: 0 }
  ch.attempts += 1
  if (await verifyPassword(input.trim(), ch.salt, ch.codeHash)) {
    ch.consumed = true
    return { ok: true }
  }
  return { ok: false, reason: 'MISMATCH', remaining: OTP_MAX_ATTEMPTS - ch.attempts }
}
```

The UI surfaces a live expiry countdown, remaining attempts, and resend cooldown. `devCode` is displayed in a clearly-labelled prototype card - a real deployment never returns it.

---

## 3. MFA hierarchy

Four methods, ranked per blueprint §9:

| Method | Tier | Proves |
| --- | --- | --- |
| Passkey | Preferred | Possession + cryptographic identity |
| Authenticator | Preferred | Possession of the authenticator |
| Email OTP | Secondary | Control of the email |
| SMS OTP | Fallback | Control of the phone number |

The preferred factor is computed as the strongest selected, never simply the first tapped:

```ts
const order: MfaMethod[] = ['PASSKEY','AUTHENTICATOR','EMAIL_OTP','SMS_OTP']
const preferred = order.find(o => methods.includes(o)) ?? null
```

Selecting only SMS or email triggers an inline warning that those can be intercepted. Eight single-use recovery codes are generated at registration.

---

## 4. RBAC

`src/lib/rbac.ts`

Thirteen permissions across six roles, evaluated by `can(role, verificationStatus, permission)`.

```ts
SYNAPTIX_ADMIN: [
  'profile:read:own',
  'admin:users',
  'admin:verification',
  'admin:security_monitoring',
]
```

**An administrator holds no health-data permission.** Per blueprint §16 - an admin should not have unrestricted access to patient health information merely by being an admin.

Two additional gates:

```ts
// Verification-gated permissions
const REQUIRES_VERIFICATION = ['health:read:authorised_patients']

// Suspended/rejected accounts collapse to profile access only
if (status === 'SUSPENDED' || status === 'REJECTED') return perm === 'profile:read:own'
```

The Architecture Inspector renders live `ALLOW` / `DENY` for six watched permissions, so the matrix is observable while clicking through.

**In production this table lives server-side.** The client copy exists only to pre-empt the UI - never to grant access.

---

## 5. Verification lifecycle

Selecting "Doctor" grants nothing. A medical account is created as:

```
ROLE = MEDICAL
VERIFICATION = PENDING
```

States: `UNVERIFIED -> PENDING -> UNDER_REVIEW -> { PROFESSIONAL_VERIFIED | INSTITUTION_VERIFIED | INFO_REQUIRED | REJECTED }`, plus `SUSPENDED` and `EXPIRED`.

`advanceVerification()` records every transition with timestamp, actor and note, so **Profile -> Professional Verification** shows a full review history. Verification sets a one-year expiry; `expireCredential()` exercises the lapse path, which restricts professional features and emits a security notification.

### Student vs professional

A medical student verifies to `INSTITUTION_VERIFIED`, never `PROFESSIONAL_VERIFIED`. Four student methods are offered (university email, student card, enrolment letter, institution confirmation) precisely so a student is never misrepresented as a licensed practitioner.

### Credential display

`maskCredential()` renders `••••••4821`. The full number is never displayed. Viewing a stored document requires step-up and writes an audit entry.

---

## 6. Step-up authentication

Ten operations require re-authentication even when signed in:

Export health data · Change email · Change phone · Change password · Disable MFA · Download records · Delete account · View credential document · Change professional role · Change experience profile

```ts
export const STEP_UP_TTL_MS = 5 * 60 * 1000
export function stepUpValid(lastStepUpAt?: number) {
  return !!lastStepUpAt && Date.now() - lastStepUpAt < STEP_UP_TTL_MS
}
```

The `useStepUp()` hook returns `{ require, modal }`. Callers wrap the sensitive action:

```ts
require('EXPORT_HEALTH_DATA', () => { /* runs only after re-auth */ })
```

Stated in the UI: *"A stolen unlocked phone should not equal a full account takeover."*

---

## 7. Sessions

| Policy | Value |
| --- | --- |
| Access token | 15 minutes |
| Idle timeout | 20 minutes |
| Refresh token | 14 days |
| Rotation | On every refresh |
| Revocation | Server-side |

Sessions carry device, platform, creation and last-active timestamps. **Profile -> Logged-in devices** lists active sessions with individual and bulk revocation. Session activity is touched on every route change.

---

## 8. Security notifications

New login, password change, MFA disabled, and credential updates each raise a notification with **This was me** / **Secure my account**. The latter revokes every other session immediately.

---

## 9. Audit trail

`audit()` in `store.ts`. Over 40 event types across authentication, health access, credentials, verification, training and access denials.

```ts
{ id, userId, event, at, device, result: 'SUCCESS'|'FAILURE'|'DENIED', detail }
```

**Append-only.** There is no delete path in the UI - deliberately, including for the account owner. The activity log filters by All / Auth / Health / Credential. Capped at 500 entries in the prototype; production ships to a WORM store or SIEM.

Notable events: `SAFETY_GATE_TRIGGERED`, `REASSURANCE_COOLDOWN_SHOWN`, `STEP_UP_REQUIRED`, `ACCESS_DENIED`, `CREDENTIAL_VERIFIED`, `EXPERIENCE_CHANGED`.

---

## 10. Data-domain separation

The leaderboard entry contains exactly:

```
Trainee_8472
Edge Score: 847
```

`TrainingIdentity.handle` is generated from `crypto.getRandomValues` at registration and never derived from the legal name. `LeaderboardRow` has four fields and no user identifier. There is no code path from a leaderboard row to a health record.

**Profile -> Where your data lives** shows this to the user directly, including the `X` marking the absent join path.

---

## 11. Native hardening

| Control | Status |
| --- | --- |
| `FLAG_SECURE` on Android | Implemented in `MainActivity.java` - blocks screenshots and task-switcher thumbnails |
| HTTPS scheme in WebView | Both platforms, keeping WebCrypto and WebAuthn in a secure context |
| WebView debugging | Disabled |
| iOS app-bound domains | `limitsNavigationsToAppBoundDomains: true` |
| Service worker caching | App shell only; `/api/` explicitly excluded; no health data cached |
| `noindex` / `no-referrer` | Set in `index.html` |
| iOS usage strings | Motion, Face ID, microphone - each explains the actual purpose |

---

## Not yet done

Tracked in [06-OPEN-ITEMS](06-OPEN-ITEMS.md). The ones that matter most:

1. `localStorage` -> encrypted native storage -> server-side. Health data should not persist on-device beyond a cache.
2. A managed identity platform. Building auth, recovery, MFA and session management in-house is not recommended.
3. Server-side Argon2id.
4. Certificate pinning, jailbreak/root detection.
5. iOS screenshot protection - no `FLAG_SECURE` equivalent exists; needs a secure-overlay technique.
6. Biometric step-up wired to Face ID / fingerprint.
7. **POPIA-first compliance review.** HIPAA is a US framework whose applicability depends on the entities involved; a South African deployment needs its own analysis.
