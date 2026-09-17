# 07 - Changelog

## v1.0.0 - 9 September 2026

First complete version. Frozen before the navigation replacement and UI revamp.

---

### Session 1 - Requirements

The blueprint was supplied as a complete UX and security architecture: conditional navigation, persona dashboards, the Surgeon's Edge and Hypochondria Neutralizer flows, friction points and safeguards, and a 26-point security architecture.

Clarified before building:

- **Deliverable** - a fully finished working app, with the information the team still owes marked for filling in
- **Depth** - full working logic: real state machines, safety-gate logic, cooldowns, persisted role
- **Form factor** - mobile, phone frame

### Session 2 - The application

Built in dependency order: domain model -> security -> design system -> screens.

- `lib/types.ts` - five data domains, 271 lines, no `any`
- `lib/crypto.ts` - PBKDF2 hashing, full OTP lifecycle, credential masking
- `lib/rbac.ts` - 13 permissions × 6 roles, step-up policy, session policy
- `lib/safety.ts` - red-flag gate, cooldown evaluation, reassurance engine
- `lib/training.ts` - sensor source, calibration, layered resistance, haptics, scoring
- `lib/store.ts` + `lib/app.ts` - persistence, audit, registration, login, verification
- `styles.css` - token architecture with persona re-binding
- 10 screen modules - onboarding, login, both dashboards, Health, Calm, Train, Scores, Profile, security
- `SidePanel.tsx` - desktop architecture inspector

Zero UI dependencies. Every icon, card, sheet, slider, switch and chart hand-built.

**~6,900 lines across 25 source files.** Clean TypeScript build.

### Session 3 - Native packaging

Wrapped with Capacitor 7. Real Android and iOS projects generated.

- `lib/platform.ts` - the single runtime branch point
- Haptics routed through Capacitor on native, `navigator.vibrate` on Android web, no-op on iOS Safari
- Sensor Preparation handles the iOS tap-to-allow gesture and reports platform and build type
- Phone frame made desktop-only; real devices render full-bleed with safe-area insets
- PWA manifest, conservative service worker, generated icon set
- `FLAG_SECURE` on Android; iOS usage strings
- **Documented the iOS haptics limitation**: `navigator.vibrate` does not exist in Safari on iOS, so the POP effect is silent on iPhone unless the native build is used

### Session 4 - Android SDK setup

Triggered by *"SDK location not found"*.

- `scripts/setup-android.mjs` - finds the SDK, escapes the Windows path correctly
- `scripts/doctor.mjs` - environment check with the fix next to each failure
- `scripts/gradle.mjs` - **fixed a real bug**: `./gradlew` does not work in Windows `cmd`
- `.github/workflows/android.yml` - cloud APK build, no local tooling
- Corrected the JDK requirement from 17 to **21** - Capacitor 7 compiles against Java 21

### Session 5 - Build troubleshooting

Three distinct failures, each fixed permanently rather than worked around.

**APK not found / Generate APK greyed out.** Cause: `Make Project` does not package an APK, and Android Studio's default project view hides `build/`. Added a Gradle `doLast` that prints the absolute path and copies the APK to the project root; added `npm run apk` and `apk:where`; added release signing via `keystore.properties`.

**`Task 'wrapper' not found in project ':app'`.** Cause: conflicting IDE state from opening the project in both IntelliJ IDEA and Android Studio. Added `npm run reset:ide`, pinned the wrapper task at the Gradle root, made `gradlew` executable, gitignored `.idea`.

**`Could not resolve project :capacitor-android` / `No variants exist`.** Cause: Capacitor's Gradle modules live inside `node_modules`, which is not committed. **Fixed by vendoring** - `android/capacitor-modules/` now holds committed copies, and `settings.gradle` prefers them. `android/` became self-contained: open in Android Studio, press Run, no Node required.

### Session 6 - v1 freeze

This documentation set. Nine documents covering architecture, features, security, design system, native builds, open items, this changelog, and the modification guide for v2.

Tagged `v1.0.0`. Archive at `synaptix-v1.0.0.zip`.

---

## What v1 contains

| | |
| --- | --- |
| Source | ~6,900 lines, 25 files |
| Screens | 30+ routes across two personas |
| Data domains | 5, logically separated |
| Permissions | 13 across 6 roles |
| Audit events | 40+ types |
| Verification states | 9 |
| Sensitive operations behind step-up | 10 |
| Open items | 38 tracked, each visible in-app |
| Platforms | Web · PWA · Android · iOS |
| Runtime dependencies | React, React DOM, React Router, Capacitor |
| UI dependencies | **None** |

---

## Next - v2

1. Replace the navigation bar with the existing one from the Synaptix Android app - see [08-MODIFICATION-GUIDE](08-MODIFICATION-GUIDE.md)
2. UI revamp
3. Fold in the deferred accessibility work
