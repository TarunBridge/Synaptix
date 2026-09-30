# Synaptix - technology stack

Version 2.5.0. Every version below is the one pinned in the repo.

---

## One-paragraph summary

Synaptix is a **cross-platform mobile application** built as a React single-page
app in TypeScript, bundled by Vite, and wrapped in a native Android shell by
Capacitor. The backend is Supabase - managed PostgreSQL with authentication,
row-level security and edge functions. Transactional email is delivered through
Resend over SMTP. The result is one codebase that runs as an installable Android
APK and, unchanged, in a browser.

---

## Architecture

```
┌──────────────────────────── Android device ───────────────────────────┐
│  MainActivity (Java)  ·  FLAG_SECURE  ·  Capacitor bridge             │
│  ┌──────────────────────── WebView (https://localhost) ────────────┐  │
│  │  React 19 + TypeScript SPA                                      │  │
│  │  React Router (HashRouter) · 15 screens · local store           │  │
│  └─────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────┬───────────────────────────────────┘
                                    │ HTTPS (supabase-js)
┌───────────────────────────────────▼───────────────────────────────────┐
│  Supabase                                                             │
│   GoTrue auth  ·  PostgreSQL 17 + RLS  ·  PostgREST  ·  Edge Functions│
│   schemas: identity · health · training · audit · app                 │
└───────────────────────────────────┬───────────────────────────────────┘
                                    │ SMTP
                             ┌──────▼──────┐
                             │   Resend    │  OTP / verification email
                             └─────────────┘
```

---

## Frontend

| Technology | Version | Role |
|---|---|---|
| **TypeScript** | 6.0 | Language. Compile-time type checking across ~11,000 lines. |
| **React** | 19.2 | UI library. Function components and hooks throughout. |
| **React Router** | 7.18 | Client-side routing. `HashRouter`, required because a WebView serves from a fixed origin with no history server. |
| **Vite** | 8.2 | Build tool and dev server. |
| **CSS** | - | Hand-written, custom properties for theming. No framework. |
| **oxlint** | 1.75 | Linter (Rust-based). |

**No state library.** A ~60-line observable store (`src/lib/store.ts`) backed by
`localStorage`, consumed through React's `useSyncExternalStore`. Redux or Zustand
would be dead weight at this size.

---

## Native shell

| Technology | Version | Role |
|---|---|---|
| **Capacitor** | 7.6 | Wraps the web build in a native app and bridges to device APIs. |
| **Java** | - | `MainActivity`, the single native source file. |
| **Gradle** | 8.11.1 | Android build system. |
| **Android Gradle Plugin** | 8.7.2 | - |
| **JDK** | 21 | Required by AGP 8.7. |

Android targets: `minSdk 23` (Android 6.0), `compileSdk`/`targetSdk 35`
(Android 15). App ID `za.co.synaptix.app`.

**Capacitor plugins:** App (lifecycle), Haptics, Motion (accelerometer/gyroscope
for the tremor-detection training exercises), Preferences, StatusBar.

The WebView is served over `https://localhost` rather than `file://`, because
WebCrypto, WebAuthn and the motion APIs all refuse to run outside a secure
context.

---

## Backend - Supabase

| Component | Role |
|---|---|
| **PostgreSQL 17** | Primary datastore. |
| **GoTrue** | Authentication: email OTP, password, TOTP MFA. |
| **PostgREST** | Auto-generated REST API over the schema. |
| **Row Level Security** | Authorisation, enforced by the database on every query. |
| **Edge Functions** | Deno/TypeScript serverless (`send-sms`, not yet deployed). |
| **supabase-js** | 2.109 - client SDK. |

### Schema design

Five schemas, separated by trust domain rather than by feature:

| Schema | Holds |
|---|---|
| `identity` | Profiles, assurance (role/verification), professional credentials |
| `health` | Pseudonymous subjects, lab panels, breathing records, symptom check-ins |
| `training` | Training identities and session metrics |
| `audit` | Append-only event log |
| `app` | Internal helper functions |

**Self-asserted vs system-concluded** is the organising principle.
`identity.profiles` is self-asserted - the user owns it and may edit it freely.
`identity.assurance` is system-concluded - it carries role and verification
status, so the client has a SELECT policy and **no write policy at all**. The
only writers are the signup trigger, the verification service
(`service_role`), and one narrow capped RPC (`declare_role`). A
`reject_self_promotion` trigger is the backstop if a policy is ever added by
mistake.

Roughly 1,400 lines of SQL across four migrations plus an adversarial test suite
(`supabase/tests/`) that attempts privilege escalation and cross-tenant reads and
asserts they fail.

---

## Email

**Resend** via custom SMTP (`smtp.resend.com:465`), configured in Supabase Auth.
Currently sending from the shared `onboarding@resend.dev` sender, which only
delivers to the account owner's address and is spam-filed by Gmail. A verified
domain resolves both.

---

## Security controls

| Control | Where |
|---|---|
| Row Level Security on every table | `0001_domains_and_rls.sql` |
| Privilege-escalation backstop trigger | `identity.reject_self_promotion()` |
| Self-declared role capped at `PENDING` | `public.declare_role()` |
| `FLAG_SECURE` - blocks screenshots and task-switcher capture | `MainActivity.java` (release builds) |
| TOTP MFA with server-held factors | Supabase MFA + `TotpSetup.tsx` |
| Custom JWT claims hook | `public.custom_access_token_hook` |
| Append-only audit log | `audit.events` |
| Anon key only on the client; RLS does the guarding | `src/lib/supabase.ts` |

---

## Tooling

Custom Node scripts in `scripts/` for APK builds (`apk.mjs`, `gradle.mjs`),
one-time Android setup (`setup-android.mjs`), Capacitor vendoring
(`vendor-capacitor.mjs`) and a brace-balance check on the Gradle files
(`check-gradle.mjs`). The image-processing scripts that generated the launcher
icons used **sharp**; they and the dependency were removed in v2.10.4 once the
assets were final, since they were one-time generators.
A Gradle task `syncWebAssets` rebuilds and copies the web bundle automatically
before every Android build, so the APK can never ship a stale bundle.

**Git** with a branch-per-concern model (`feature/*`, `fix/*`, `chore/*`) merged
`--no-ff` into `develop`, then tagged on `master`. See `docs/GIT-WORKFLOW.md`.

---

## Scale

| Measure | Value |
|---|---|
| TypeScript / TSX / CSS | ~10,970 lines |
| SQL (migrations + tests) | ~1,367 lines |
| Screens | 15 |
| Runtime dependencies | 10 |

---

## Platform scope

**Android only.** The `ios/` project was removed in v2.7.2 along with
`@capacitor/ios`, the `npm run ios` scripts and the `ios` block in
`capacitor.config.ts`. The PWA layer - service worker, web manifest, Apple
standalone meta tags, the desktop architecture inspector and the iOS branches
in `platform.ts` - was removed in v2.10.4 for the same reason: one target,
nothing in the tree that cannot be demonstrated on the device.

Nothing was lost: building for iOS needs macOS and Xcode, which this project
has no access to, so the folder was 15 files of scaffolding that could never be
compiled or tested. Capacitor can regenerate it with `npx cap add ios` if a Mac
ever becomes available.

## Is this a web app?

No. It is an installed Android application. The confusion is worth addressing
because `capacitor.config.ts` sets `androidScheme: 'https'`.

Capacitor packages the compiled React bundle **inside the APK**, at
`android/app/src/main/assets/public/`. At launch, `MainActivity` opens a WebView
pointed at those local files. The `https://localhost` origin is internal to the
WebView: nothing is fetched over the network to render the interface, and the
app runs with no connection beyond the calls Supabase needs.

The scheme matters only because WebCrypto, the motion sensors and WebAuthn all
refuse to run outside a **secure context**, and `file://` does not qualify.

The practical consequence is for passkeys. WebAuthn binds a credential to a
domain, and `localhost` is not a domain anyone owns, so no passkey can be
registered against it. That is a property of WebAuthn, not of Capacitor - a
fully native Kotlin app would face the same requirement, because a passkey is
by definition a credential tied to a verifiable origin.

## Deliberately not used

| Not used | Why |
|---|---|
| Redux / MobX / Zustand | A 60-line store covers the need. |
| Tailwind / MUI / Bootstrap | The design is bespoke; a framework would be fought, not used. |
| React Native / Flutter | Capacitor keeps one codebase running in both a browser and an APK, which suits a prototype that must be demoed either way. |
| Firebase | Supabase gives real PostgreSQL and RLS - authorisation lives in the database, not in application code. |
| A custom backend server | Supabase supplies auth, API and RLS; hand-rolling authentication for a health app is the wrong risk. |

---

## Not yet implemented

- SMS OTP - edge function written, not deployed.
- True passkeys / fingerprint - needs Capacitor 8, native Credential Manager, a
  registered domain and `assetlinks.json`.
- Login-time TOTP step-up - the adapter method exists; the Login screen does not
  yet call it.
- Real health-data writes - the schema and RLS exist; the Home tab currently
  renders seeded illustrative content.
