# 01 - Architecture

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript 5.9 (strict) | The domain has genuinely complex state - verification lifecycles, permission matrices, safety gates. Types carry that weight. |
| UI | React 19 | Hooks map cleanly onto the state machines; no class components anywhere. |
| Build | Vite 8 | ~250 ms production builds, instant HMR. |
| Routing | React Router 7, `HashRouter` | Hash routing works from `file://`, a static-host subpath, and the Capacitor WebView with no server rewrite rules. |
| Styling | Hand-written CSS with custom properties | Persona theming is a token re-bind on one attribute. No runtime CSS-in-JS cost, no Tailwind config to fight. |
| State | Custom store + `useSyncExternalStore` | ~40 lines. Redux/Zustand would be ceremony for a single persisted root object. |
| Native | Capacitor 7 | Same codebase to Android and iOS; the alternative was a React Native rewrite. |
| Crypto | WebCrypto (PBKDF2) | Real hashing in the browser, with a documented server-side Argon2id upgrade path. |

**Zero UI dependencies.** Every icon, card, button, sheet, slider, switch, chart and progress bar is hand-built. That was deliberate - it means the design system is fully owned and nothing in the visual layer is locked to a third-party release cycle. It matters for the v2 revamp: nothing to fight, nothing to override.

---

## Layering

```
        screens/          React. Composition and copy.
            │
            ▼
       components/        Presentational primitives. No domain knowledge.
            │
            ▼
          lib/            Pure logic. No JSX, no React (except the useApp hook).
            │
            ▼
    store.ts -> localStorage
```

The rule held throughout: **`lib/` never imports from `screens/` or `components/`.** Every file in `lib/` is portable to another runtime - React Native, a Node service, or a Kotlin port via transliteration. That is what makes the safety gate and RBAC matrix reusable rather than trapped in the UI.

---

## Data domains

Five logically separate domains, mirroring the blueprint's §12-13. In v1 they are separate structures inside one persisted object; in production they are separate databases.

```
                    AUTH DOMAIN
                 AuthAccount · Session · MfaConfig
                         │
                    IDENTITY DOMAIN
        IdentityRecord · ProfessionalIdentity · CredentialDocument
                         │
        ┌────────────────┴────────────────┐
        ▼                                 ▼
   HEALTH VAULT                    TRAINING DOMAIN
LabPanel · BreathingRecord      TrainingIdentity · TrainingSession
   SymptomEntry                       (pseudonymous handle)
        │                                 │
        └────────────────┬────────────────┘
                         ▼
                    AUDIT DOMAIN
                AuditRecord (append-only)
```

### The separation that matters most

`TrainingIdentity` carries a **pseudonymous handle** (`Trainee_8472`) generated at registration from `crypto.getRandomValues`. It is never derived from the legal name. The leaderboard reads only from the training domain.

There is **no join path** from a leaderboard row back to a health record. Not a policy - a structural fact. `LeaderboardRow` contains exactly `{ rank, handle, edgeScore, isYou }`.

This is visible to the user at **Profile -> Where your data lives**.

---

## State management

`src/lib/store.ts` - a class with a `Set<Listener>`, exposed to React via `useSyncExternalStore`.

```ts
store.set((s) => ({ ...s, identity: { ...s.identity, experience: 'MEDICAL_TRAINEE' } }))
```

Every write is immutable, persists to `localStorage` synchronously, and notifies subscribers. Components subscribe with `useApp()`, which returns the whole root state.

**Why not Redux/Zustand/Jotai:** one persisted root object, no async middleware, no time travel needed. The store is 40 lines and has no failure modes worth debugging.

**The v2 consideration:** `localStorage` is correct for a prototype and wrong for a shipping health app - it's plaintext on disk and readable by any script in the WebView. `@capacitor/preferences` is already installed for the EncryptedSharedPreferences / Keychain upgrade. The real fix is a backend. See [06-OPEN-ITEMS](06-OPEN-ITEMS.md).

---

## Routing and the persona split

`src/App.tsx` holds every route. Nested layout via a single `<Shell />` route.

```
/                        redirect on auth + onboarding state
/onboarding              three-path registration wizard
/login                   credentials -> MFA -> OTP
/recover                 account recovery sequence

<Shell>                  phone frame + viewport + tab bar
  /app/home              PatientHome or MedicalHome, chosen at render
  /app/health/*          8 routes  - Patient
  /app/calm/*            7 routes  - Patient (guarded)
  /app/train/*           2 routes  - Medical (guarded)
  /app/scores/*          2 routes  - Medical (guarded)
  /app/profile/*         10 routes - shared
```

Three mechanisms do the persona work:

**1. Tab set selection** - `Shell` reads `experienceOf(state)` and picks `PATIENT_TABS` or `MEDICAL_TABS`.

**2. Route guards** - `<MedicalOnly>` and `<PatientOnly>` redirect to `/app/home` if the experience doesn't match. A patient who deep-links to `/app/train` bounces.

**3. Dispatch at `/app/home`** - one route, two components:

```tsx
function Home() {
  const s = useApp()
  return experienceOf(s) === 'PATIENT' ? <PatientHome /> : <MedicalHome />
}
```

### Immersive routes

`/app/train/edge` and `/app/calm/check` hide the tab bar. Both are focused, multi-step flows where an escape hatch would undermine the design - you should not be able to abandon the Neutralizer's safety gate by tapping another tab.

```ts
const IMMERSIVE = ['/app/train/edge', '/app/calm/check']
```

---

## The persona switch, end to end

Changing one field cascades through the entire application:

```
identity.experience = 'MEDICAL_TRAINEE'
        │
        ├─-> <PhoneShell data-experience>   CSS custom properties re-bind
        │       --accent  teal -> amber
        │       --card    #101825 -> #0e131d
        │       --density 1 -> 0.86
        │
        ├─-> Shell picks MEDICAL_TABS        Health/Calm -> Train/Scores
        │
        ├─-> Home renders MedicalHome        Edge Score, not reassurance
        │
        └─-> Route guards flip               /app/calm now redirects
```

No component branches on persona internally. They read tokens and receive props. **That is why the v2 revamp is tractable** - the persona logic is in the shell and the tokens, not scattered through the screens.

---

## Type system

`src/lib/types.ts` - 271 lines, no `any`, all domain types in one file.

Notable modelling decisions:

```ts
// Role and verification are orthogonal. Selecting "Doctor" grants nothing.
type Role = 'PATIENT' | 'MEDICAL_STUDENT' | 'DOCTOR' | 'NURSE' | 'ALLIED_HEALTH' | 'SYNAPTIX_ADMIN'
type VerificationStatus = 'UNVERIFIED' | 'PENDING' | 'UNDER_REVIEW' | 'INFO_REQUIRED'
  | 'INSTITUTION_VERIFIED' | 'PROFESSIONAL_VERIFIED' | 'REJECTED' | 'SUSPENDED' | 'EXPIRED'

// Experience is a presentation concern, deliberately separate from Role.
type ExperienceProfile = 'PATIENT' | 'MEDICAL_TRAINEE'
```

Keeping `ExperienceProfile` separate from `Role` is what stops the UI from ever becoming the authority on access. A user can switch experience; it changes what they *see*, never what they may *do*.

`CredentialDocument.encryptedAtRest` is typed as the literal `true` - it cannot be constructed as `false`.

---

## Build output

```
dist/index.html      0.6 kB
dist/*.css          16.4 kB   4.7 kB gzipped
dist/*.js          414 kB    120 kB gzipped
```

Single bundle, no code splitting - at 120 kB gzipped it isn't warranted, and a single request suits the WebView. Production build takes ~260 ms.
