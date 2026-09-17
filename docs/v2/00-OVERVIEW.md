# Synaptix v2.0.0 - Documentation

Frozen **21 August 2026**, after the navigation replacement and UI overhaul.

v1 was a dark, hand-drawn prototype proving the architecture. v2 is the same
architecture wearing a real product skin: a light medical palette taken from the
brand screens, a navigation bar built from photographs of actual surgical
instruments, and a full accessibility layer.

---

## Read in this order

| # | Document | What it covers |
| --- | --- | --- |
| 00 | **This file** | What changed from v1, the file map, how to run it |
| 01 | [Design system](01-DESIGN-SYSTEM.md) | Palette, day/night, high contrast, type, splash |
| 02 | [Navigation](02-NAVIGATION.md) | The Surgical Tray - structure, morph, editing tabs |
| 03 | [Asset pipeline](03-ASSET-PIPELINE.md) | How the instrument photographs are processed |
| 04 | [Screens](04-SCREENS.md) | Every screen added or restructured since v1 |
| 05 | [Content and security](05-CONTENT-SECURITY.md) | Moderation, password change, recovery, display names |
| 06 | [Open items](06-OPEN-ITEMS.md) | Everything still needing a decision or content |
| 07 | [Changelog](07-CHANGELOG.md) | Build history, in order, with the bugs worth remembering |
| 08 | [Modification guide](08-MODIFICATION-GUIDE.md) | **Start here before changing anything** |

v1's documentation is preserved unchanged in [`../v1/`](../v1/). The architecture
chapters there - data domains, RBAC, the safety gate, the training engine - still
describe v2 accurately. Nothing in the domain layer was rewritten.

---

## What changed from v1

| | v1 | v2 |
| --- | --- | --- |
| Palette | Dark, `#0a0e17` | Light, `#F4F4F4` with teal `#0D9488` |
| Persona accents | Teal / amber | Teal / clinical blue |
| Navigation | Four flat tabs | Surgical instrument tray, morphing out of a steel bowl |
| Icons | Hand-drawn SVG line art | Photographs of real instruments, silverised |
| Tabs | Home · Health · Calm · Profile | Home · **Tests** · Calm/**Train** · Profile |
| Themes | One | Day, night, and high contrast for each |
| Accessibility | None | Full settings screen: theme, contrast, text size, typeface, motion |
| Splash | None | Brand lock-up, matched to the reference |
| Account management | None | Profile photo, password change, personal details |
| Content safety | Safety gate only | Plus a content filter on every published field |

### What did not change

The domain layer. `types.ts`, `rbac.ts`, `safety.ts`, `training.ts`, `store.ts` are
substantially as v1 left them. The red-flag gate, the reassurance cooldown, the
permission matrix, the verification lifecycle and the audit trail all survived a
complete visual rebuild untouched - which was the point of keeping logic out of
the components.

---

## File map

```
synaptix/
├─ src/
│  ├─ lib/                          2,395 lines - logic, no JSX
│  │  ├─ app.ts             379   registration, login, verification, account actions
│  │  ├─ training.ts        336   sensors, calibration, scoring, handle validation
│  │  ├─ types.ts           273   domain model across five data domains
│  │  ├─ moderation.ts      225   NEW - content screening for published text
│  │  ├─ platform.ts        217   native vs web: haptics, motion, service worker
│  │  ├─ store.ts           214   persistence, audit writer, seed data
│  │  ├─ safety.ts          209   red-flag gate, cooldown, reassurance engine
│  │  ├─ crypto.ts          166   password hashing, OTP lifecycle
│  │  ├─ rbac.ts            136   permission matrix, step-up, session policy
│  │  ├─ theme.ts           128   NEW - theme and accessibility preferences
│  │  └─ image.ts           112   NEW - avatar processing, name and DOB validation
│  │
│  ├─ assets/instruments/          NEW - content-hashed instrument photographs
│  │  └─ index.ts                  generated barrel
│  │
│  ├─ components/
│  │  ├─ tray/
│  │  │  ├─ tray.css        411   NEW - the tray, bowl, slots and morph
│  │  │  ├─ SurgicalTray    236   NEW - spring, reveal clip, choreography
│  │  │  └─ icons.tsx       179   photo icons plus the drawn Profile figure
│  │  ├─ ui.tsx            139   Card, Button, Field, Sheet, icons, helpers
│  │  ├─ SidePanel.tsx     112   desktop architecture inspector
│  │  └─ shell.tsx         109   PhoneShell, NavBar, tab definitions
│  │
│  ├─ screens/                     5,085 lines
│  │  ├─ Onboarding.tsx    915   three registration paths, photo, DOB, name rules
│  │  ├─ Train.tsx         799   Surgeon's Edge, ten screens, plus Scores entry
│  │  ├─ Calm.tsx          754   Neutralizer flow and exercises
│  │  ├─ Health.tsx        430   the Tests tab and its detail screens
│  │  ├─ SecurityScreens   428   MFA, devices, notifications, audit, data
│  │  ├─ Profile.tsx       402   profile, experience, verification, step-up
│  │  ├─ Scores.tsx        284   Edge Score, leaderboard, display name
│  │  ├─ Login.tsx         248   sign-in, MFA, working recovery
│  │  ├─ Account.tsx       243   NEW - photo, details, password change
│  │  ├─ Accessibility     225   NEW - theme, contrast, size, typeface, motion
│  │  ├─ MedicalHome       140   medical dashboard
│  │  ├─ PatientHome       111   patient dashboard
│  │  ├─ Reset.tsx          62   NEW - #/reset test-data tool
│  │  └─ Splash.tsx         44   NEW - brand lock-up
│  │
│  ├─ App.tsx              186   router, shell, persona guards, splash gate
│  └─ styles.css           933   tokens, themes, components
│
├─ assets-source/                  NEW - original photographs, for reprocessing
├─ scripts/
│  └─ process-instruments.mjs      NEW - the cutout and silverising pipeline
├─ android/ · ios/                 Capacitor projects
└─ docs/v1 · docs/v2
```

Roughly **10,400 lines** across source, styles and scripts.

---

## Running it

```bash
npm install
npm run dev                  # http://localhost:5173
npm run doctor               # native build prerequisites
npm run apk                  # installable Android APK
npm run assets:instruments   # reprocess the instrument photographs
npm run test:moderation      # content filter regression suite
```

Test data: **Profile -> Reset prototype data**, or navigate to `#/reset`.
See [08-MODIFICATION-GUIDE](08-MODIFICATION-GUIDE.md) for the variants.

---

## Restoring a version

```bash
git checkout v2.0.0
git checkout v1.0.0                # the dark prototype
git diff v1.0.0 v2.0.0 --stat      # what moved
```

Archives sit beside the project folder as `synaptix-v1.0.0.zip` and
`synaptix-v2.0.0.zip`.
