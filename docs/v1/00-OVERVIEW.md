# Synaptix v1.0.0 - Documentation

Frozen **9 September 2026**, immediately before the navigation replacement and UI revamp.

This folder is the complete record of what v1 is, how it was built, and why each decision was made. It exists so the next phase can change things confidently - knowing what is load-bearing and what is cosmetic.

---

## Read in this order

| # | Document | What it covers |
| --- | --- | --- |
| 00 | **This file** | What v1 is, how it came to exist, the file map |
| 01 | [Architecture](01-ARCHITECTURE.md) | Stack, data model, state, routing, data-domain separation |
| 02 | [Features](02-FEATURES.md) | Every feature, screen by screen, and how each was implemented |
| 03 | [Security](03-SECURITY.md) | Auth, crypto, RBAC, verification lifecycle, audit, step-up |
| 04 | [Design system](04-DESIGN-SYSTEM.md) | Tokens, persona theming, components, the navigation layer |
| 05 | [Native builds](05-NATIVE-BUILD.md) | Capacitor, Android, iOS, the platform abstraction |
| 06 | [Open items](06-OPEN-ITEMS.md) | Everything still needing a decision or content from the team |
| 07 | [Changelog](07-CHANGELOG.md) | Build history, in order |
| 08 | [Modification guide](08-MODIFICATION-GUIDE.md) | **Start here for the v2 nav swap and UI revamp** |

If you only read one thing before the revamp, read **08**.

---

## What Synaptix v1 is

A working mobile application implementing the *one platform, two experiences* blueprint. Shared authentication, data infrastructure and compliance controls, with navigation, terminology, visual hierarchy and default actions that adapt to the user's declared persona.

It is a **functional prototype**, not a shipping product. The distinction matters and is honoured throughout:

- Real logic - state machines, cryptography, permission evaluation, sensor capture and scoring all genuinely execute.
- Local persistence - no backend exists. State lives in `localStorage`.
- No real clinical content - every rule set, reference range and educational article is scaffolding awaiting clinical governance sign-off.
- Unresolved items are visible **in the app itself** as amber notes on the screen they affect, not buried in a document.

### Two personas, one codebase

| | Patient | Medical Trainee |
| --- | --- | --- |
| Tab 1 | Home | Home |
| Tab 2 | Health | Train |
| Tab 3 | Calm | Scores |
| Tab 4 | Profile | Profile |
| Accent | Teal `#7dd3c0` | Amber `#ffb648` |
| Density | Generous | Tight (0.86×) |
| Home leads with | Reassurance | Edge Score + Resume |
| Language | Interpretive | Performance |

Home and Profile are constant. Slots 2 and 3 bifurcate. Everything else - theme, density, copy, route guards - derives from a single field: `identity.experience`.

---

## How it was built

Six sessions, each driven by a specific request.

1. **Foundation.** The blueprint was supplied as a complete UX and security architecture. Requirements clarified: a fully working mobile app, full-stack logic, phone form factor, with everything unresolved marked for the team to fill in.
2. **Implementation.** Vite + React + TypeScript. Domain model first, then the security layer, then the design system, then the screens. Approximately 6,900 lines across 25 source files.
3. **Native packaging.** Wrapped with Capacitor. Real Android and iOS projects generated. A platform abstraction added for haptics, motion permission and the native shell.
4. **Android SDK setup.** `local.properties` tooling, an environment doctor, a cross-platform Gradle runner, and a cloud CI build.
5. **Build troubleshooting.** IDE state resets, the Gradle wrapper root-project issue, and the Capacitor `node_modules` dependency - resolved permanently by vendoring the Capacitor Android modules into the repository.
6. **Freeze.** This documentation set, tagged `v1.0.0`.

Full detail in [07-CHANGELOG](07-CHANGELOG.md).

---

## File map

```
synaptix/
├─ src/
│  ├─ lib/                    Logic. No JSX. Portable.
│  │  ├─ types.ts       271   Domain model across all five data domains
│  │  ├─ crypto.ts      166   Password hashing, OTP lifecycle, masking
│  │  ├─ rbac.ts        136   Permission matrix, step-up, session policy
│  │  ├─ safety.ts      209   Red-flag gate, cooldown, reassurance engine
│  │  ├─ training.ts    288   Sensors, calibration, layers, haptics, scoring
│  │  ├─ store.ts       214   Persistence, audit writer, seed data
│  │  ├─ app.ts         285   Registration, login, verification, sessions
│  │  └─ platform.ts    185   Native vs web: haptics, motion, service worker
│  │
│  ├─ components/
│  │  ├─ ui.tsx         139   Icons, Card, Button, Field, Bar, Sheet, helpers
│  │  ├─ shell.tsx       91   PhoneShell, StatusBar, TabBar, NavBar  <- nav lives here
│  │  └─ SidePanel.tsx  111   Desktop architecture inspector (not a product surface)
│  │
│  ├─ screens/
│  │  ├─ Onboarding.tsx 787   Three registration paths, 7-14 steps each
│  │  ├─ Login.tsx      174   Credentials, MFA selection, recovery
│  │  ├─ PatientHome    126   Patient dashboard
│  │  ├─ Health.tsx     381   Health tab + labs, breathing, trends, learn
│  │  ├─ Calm.tsx       750   Calm tab + Neutralizer flow + exercises
│  │  ├─ MedicalHome    155   Medical dashboard
│  │  ├─ Train.tsx      768   Surgeon's Edge, all ten screens
│  │  ├─ Scores.tsx     182   Edge Score, skills, leaderboard
│  │  ├─ Profile.tsx    380   Profile, experience switch, verification
│  │  └─ SecurityScreens 428  MFA, devices, notifications, audit, data
│  │
│  ├─ App.tsx           140   Router, shell layout, persona guards
│  ├─ main.tsx           14   Entry
│  └─ styles.css        505   Design tokens and every component style
│
├─ android/                   Capacitor Android project (committed)
│  └─ capacitor-modules/      Vendored Capacitor libs - builds without node_modules
├─ ios/                       Capacitor iOS project (committed)
├─ scripts/                   doctor, setup-android, apk, gradle, vendor, reset-ide
├─ public/                    PWA manifest, service worker, icons
├─ docs/                      This documentation set
├─ BUILD.md                   Compiling and installing, with troubleshooting
└─ README.md                  Project index
```

---

## Running it

```bash
npm install
npm run dev          # http://localhost:5173
npm run doctor       # check native build prerequisites
npm run apk          # build an installable Android APK
```

Full instructions, including iOS and troubleshooting, in [BUILD.md](../BUILD.md).

---

## Restoring v1 later

```bash
git checkout v1.0.0          # inspect the frozen version
git checkout -b v1-fix v1.0.0  # branch from it
```

A standalone archive is also at `synaptix-v1.0.0.zip` alongside the project folder.
