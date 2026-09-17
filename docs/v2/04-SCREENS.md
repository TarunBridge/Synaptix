# 04 - Screens

Only what is new or restructured since v1. Screens unchanged in behaviour -
Patient Home, Medical Home, the Neutralizer flow, Surgeon's Edge, the security
screens - are documented in [`../v1/02-FEATURES.md`](../v1/02-FEATURES.md) and
still accurate.

---

## Splash · NEW

`src/screens/Splash.tsx` · 44 lines

Brand lock-up on `#F4F4F4`, 2.0s with a 320ms fade. Shows once per app launch,
not per navigation, and is skipped entirely when arriving on `#/reset`.

`Wordmark` exports the same lock-up, now heading Welcome and Login.

---

## Tests - renamed and restructured

`src/screens/Health.tsx` · 430 lines

Was "Health". Test results are the point of the tab, so labs lead and the
supporting material sits beneath.

| Route | Content |
| --- | --- |
| `/app/tests` | Overview and section list |
| `.../labs`, `.../labs/:panelId` | Panels; detail with numbers one level deeper |
| `.../breathing` | Patient only - medical trainees reach it under Train |
| `.../trends`, `.../analyses`, `.../monitoring`, `.../learn` | As v1 |

`/app/health/*` still redirects, including a persona-aware redirect for
breathing, so old deep links and recorded audit paths resolve.

**`LearnLink`** now appears at the foot of lab detail and trends. The question
*"what does this number mean?"* arises where the numbers are; previously the
answer only existed on the Tests index.

---

## Train - absorbed Scores

`src/screens/Train.tsx` · 799 lines

Scores was a top-level tab in v1. It now sits inside Train alongside Leaderboard
and Breathing, beneath the primary Start training action - Train is the action,
Scores is the readout on it.

`/app/train/scores`, `/app/train/leaderboard`, `/app/train/breathing`. Old
`/app/scores/*` paths redirect.

Scores and Leaderboard gained `NavBar` back buttons with an **explicit**
`/app/train` target rather than history-based back, since both are reachable from
Train *and* from the Edge Score card on Home.

---

## Account · NEW

`src/screens/Account.tsx` · 243 lines

Reached by tapping the profile card.

**Photo** - centre-cropped and downscaled to a 256px JPEG before storage. Camera
roll shots are routinely 3-5 MB and would exhaust the `localStorage` quota within
a couple of saves. Shared with onboarding via `lib/image.ts` so the two cannot
drift.

**Personal details** - legal name, preferred name, date of birth, email, mobile.
Read-only by design: the legal name is matched against a professional register
and the email is a proven contact method, so changing either belongs in
re-verification rather than a text field. The screen says so and offers
*Request a change* instead of leaving a dead control.

**Password change** - re-verifies the current password, rehashes with a fresh
salt, **revokes every other session**, and raises a security notification. Behind
step-up auth.

---

## Accessibility · NEW

`src/screens/Accessibility.tsx` · 225 lines

Theme, contrast, text size, typeface, bold text, underline links, reduce motion,
plus a live preview card. Covered in
[01-DESIGN-SYSTEM](01-DESIGN-SYSTEM.md).

`useA11y()` is the shared hook; `QuickThemeToggle` is the day/night control in the
Profile header.

---

## Onboarding - identity step rebuilt

`src/screens/Onboarding.tsx` · 915 lines

**Optional profile photo**, same pipeline as Account.

**Digits stripped from names as typed**, with a brief note so it does not feel
broken. The filter is `\p{L}`-based, not A-Z - an ASCII filter would mangle
Zoë, van der Merwe and every non-Latin script.

**Date of birth is now asked of everyone**, not only professionals, with a
validated picker: no future dates, an 18-year floor, a 120-year ceiling, live age
readout, and a `max` attribute so the native date UI will not offer an under-age
date in the first place.

Copy states where it gets verified later, and this differs by persona - against
the professional register, or against ID at account recovery plus correct
reference ranges on lab results.

The intent selector uses the slate panel from the brand screens.

---

## Login and recovery - the dead end closed

`src/screens/Login.tsx` · 248 lines

Reset lived behind auth and recovery was illustrative only, so forgetting the
demo password locked you out entirely.

- Sign-in carries a **Testing this prototype?** card with a Reset action, reachable without an account
- **Recovery actually resets the password** now: strength-checked entry, fresh salt, every session revoked, `PASSWORD_RESET` audited, notification raised. The timeline steps above it remain illustrative and are labelled as such
- The empty state is centred and carries the wordmark

---

## Reset · NEW

`src/screens/Reset.tsx` · 62 lines

| URL | Clears |
| --- | --- |
| `#/reset` | Everything |
| `#/reset?keep=theme` | Data only - keeps display settings |
| `#/reset?only=theme` | Display settings only |

There are two storage keys - `synaptix.state.v1` and `synaptix.a11y.v1` - and the
old Profile button only cleared one. Both Profile and the inspector now route
here so there is a single code path.

**Prototype tool. Remove before production** - it destroys data with no
confirmation and no authentication.

---

## Scores - working display name

`src/screens/Scores.tsx` · 284 lines

The **Change** button was a dead control. It now opens a sheet with validation,
a live character count, a pseudonym generator, and a warning shown only when the
chosen name is *not* pseudonymous.

See [05-CONTENT-SECURITY](05-CONTENT-SECURITY.md).
