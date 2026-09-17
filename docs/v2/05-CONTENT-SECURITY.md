# 05 - Content and security

Additions since v1. The core security model - PBKDF2 hashing, the OTP lifecycle,
the RBAC matrix, the verification state machine, step-up auth, the audit trail -
is unchanged and documented in [`../v1/03-SECURITY.md`](../v1/03-SECURITY.md).

---

## Content screening

`src/lib/moderation.ts` · 225 lines · `npm run test:moderation`

### Where it applies, and where it must not

Screening runs on text that is **published or shown to others**: leaderboard
display names, preferred names, legal names.

It is deliberately **off** for the Neutralizer's free-text symptom field. That is
private clinical text written by someone frightened or in pain, and people swear
when they are frightened or in pain. Rejecting *"it hurts like hell"* would
punish distress and push a user out of a safety flow. The field's placeholder
now reads *"say it however you like"*, with *"Private to you. Nobody else sees
this."* beneath it.

### Four policies

| Policy | Used for | Behaviour |
| --- | --- | --- |
| `public` | Leaderboard handle | Strictest; adds title and gibberish checks |
| `display` | Preferred name | Blocks severe and reserved terms |
| `legal` | Legal name | Lenient - real surnames must never be rejected |
| `private` | Clinical free text | Returns `ok` immediately |

### The Scunthorpe problem is worse in a medical app

A naive substring filter blocks **analysis, analgesic, anal fissure, assessment,
assistant, cocci, therapist, specialist, titration**. All legitimate clinical
vocabulary.

Severe terms are therefore matched only *after* a known-safe word list has been
subtracted from the string. Fifteen regression assertions cover exactly this.

### Evasion handling

Normalisation collapses diacritics, leetspeak (`0->o`, `@->a`, `$->s`), padding
punctuation and repeated letters. Severe terms are checked against both the
normal form **and** a fully-collapsed skeleton, so `fuuuuck` cannot slip past
while genuine doubles like `assess` and `Cassidy` stay intact.

The tests found this: `fuuuuck` passed the first implementation because the
repeat-collapse left doubles.

### Title impersonation

`Dr`, `Doctor`, `Prof`, `Nurse`, `Surgeon`, `Registrar` and similar are blocked in
display names **unless** the account is `PROFESSIONAL_VERIFIED` *and* holds a
licensed role.

This is blueprint §6 - *a medical student should never accidentally be
represented as a licensed doctor* - which was enforced in the verification model
but had a hole in the one field users can freely type into. `Synaptix`, `admin`,
`support` and similar are blocked outright.

### Ceiling

An English wordlist is a floor. A South African launch needs isiZulu, isiXhosa,
Afrikaans and Sesotho coverage, a maintained service, and a **human appeal path** -
a filter that wrongly rejects someone's actual surname needs a route to a person.

---

## Display names

`validateHandle()` in `lib/training.ts`, surfaced in the Scores sheet.

| Check | Reason |
| --- | --- |
| 3-24 characters | Length |
| Letters, numbers, spaces, `. _ -` only | Charset |
| No email shapes | People paste contact details into name fields |
| No phone shapes | Same |
| No cohort collision | `leaderboard()` matches your row by handle - a duplicate marked **two** rows as "YOU" |
| Content screening, `public` policy | Titles, reserved terms, profanity |

The sheet also offers **Generate a new pseudonym**, and shows a warning only when
the chosen name is not pseudonymous:

> **This name is visible to your whole cohort.** Using your real name is entirely
> optional and can be undone at any time.

The audit entry records that a change occurred and whether the user moved away
from a pseudonym - **never the value**, since that would write a self-identified
name into the audit log.

---

## Password change and recovery

**Change** (`Account -> Change password`) re-verifies the current password -
being signed in is not sufficient - rehashes with a fresh salt, revokes every
other session, and raises a notification. Behind step-up auth.

**Recovery** (`Login -> Trouble signing in?`) now genuinely resets: strength-checked
entry, fresh salt, **all** sessions revoked, `PASSWORD_RESET` audited, notification
raised. The identity-verification timeline above it stays illustrative and is
labelled so - in production none of those steps may be skipped.

---

## Input validation

`src/lib/image.ts`

**Names** - digits stripped as typed, `\p{L}`-based so every alphabet passes.
Verified: `Zoë O'Brien-Smith`, `van der Merwe`, `李伟` all survive unchanged;
`Thandeka2000` -> `Thandeka`.

**Date of birth** - no future dates, 18-year floor, 120-year ceiling. The
constant also drives the picker's `max`, so the native UI will not offer an
under-age date. Boundary verified: an 18th birthday today passes, one day short
fails.

**Avatars** - must be an image, under 12 MB, centre-cropped and downscaled to a
256px JPEG at quality 0.82 before storage.

---

## Still open

Carried from v1 and unchanged:

1. `localStorage` -> encrypted native storage -> server-side. Health data should not persist on-device beyond a cache.
2. A managed identity platform. Building auth, recovery, MFA and session management in-house is not recommended.
3. Server-side Argon2id; the browser can only offer PBKDF2, and production must not hash client-side.
4. Certificate pinning, jailbreak/root detection.
5. iOS screenshot protection - no `FLAG_SECURE` equivalent exists.
6. Biometric step-up wired to Face ID / fingerprint.
7. **POPIA-first compliance review.** HIPAA is a US framework whose applicability depends on the entities involved.

New in v2:

8. A maintained moderation service with South African language coverage and an appeal path.
9. Profile photos belong in private object storage with the same controls as credential documents, not in the identity record.
10. Remove the `#/reset` route before any build that reaches a real user.
