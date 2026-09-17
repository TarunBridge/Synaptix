# 05 - Native builds

Full step-by-step instructions live in [../BUILD.md](../BUILD.md). This document covers the *architecture* of the native packaging - what was added and why.

---

## Approach

Capacitor 7 rather than a React Native rewrite. The web app is built to `dist/`, copied into each native project's assets, and served inside a WebView from `https://localhost`.

The HTTPS scheme is not cosmetic - WebCrypto, WebAuthn and the motion APIs all require a secure context and refuse to run from `file://`.

```
src/  ──build──▶  dist/  ──cap sync──▶  android/app/src/main/assets/public/
                                    └─▶  ios/App/App/public/
```

**Consequence:** the native projects serve a *copy*. Every web change needs `npm run sync`. Pressing Run in Android Studio does not rebuild the web bundle.

---

## The platform abstraction

`src/lib/platform.ts` - the single place the app branches on runtime. Everything else stays platform-agnostic.

```ts
isNative()            // Capacitor WebView vs browser
platform()            // 'ios' | 'android' | 'web'
isStandalone()        // native or installed PWA
hapticEngine          // Taptic / vibrate / no-op
requestMotionAccess() // handles the iOS gesture requirement
initNativeShell()     // status bar styling, sets data-native
registerServiceWorker()
capabilities()        // capability report shown in Sensor Preparation
```

Capacitor plugins are imported **lazily**, so the pure-web build never loads them and never crashes when they are absent.

### Haptics - the one real platform difference

**`navigator.vibrate` does not exist in Safari on iOS.** No polyfill, no permission, no workaround. Apple has never shipped it.

That means the POP effect and the layered-resistance haptic bed - the sensory core of Surgeon's Edge - are **silent on any iPhone unless the native build is used**.

Handled three ways rather than failing silently:

1. `hapticEngine` routes to Capacitor Haptics on native (real Taptic Engine, better than `vibrate` ever was), `navigator.vibrate` on Android web, no-op on iOS Safari.
2. `capabilities().hapticsNote` returns an explanation.
3. Sensor Preparation displays it: *"iOS browsers cannot produce haptics. Install the native build for Taptic feedback."* It also reports the running platform and build type, so a tester cannot misreport a silent iPhone as a bug.

**Product implication:** if iOS trainees matter, native iOS is a requirement, not an option.

### Motion permission

iOS 13+ requires `DeviceMotionEvent.requestPermission()` from inside a user gesture, over HTTPS. Native iOS grants sensors without the prompt. `motionNeedsGesture()` detects the case and Sensor Preparation waits for an explicit tap instead of auto-probing and appearing broken.

---

## Capability matrix

| | Android browser | Android PWA | Android native | iOS Safari | iOS PWA | iOS native |
| --- | --- | --- | --- | --- | --- | --- |
| Full UI, all flows | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| WebCrypto | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Motion + gyroscope | ✅ | ✅ | ✅ | ⚠️ tap | ⚠️ tap | ✅ |
| **Haptics / POP** | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ |
| Passkeys | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Push notifications | ✅ | ✅ | ✅ | ❌ | ⚠️ 16.4+ | ✅ |
| Screenshot blocking | ❌ | ❌ | ✅ | ❌ | ❌ | ⚠️ todo |

---

## PWA

`public/manifest.webmanifest` and `public/sw.js`. Standalone display, portrait, generated icon set including maskable and apple-touch.

The service worker is **deliberately conservative**:

```js
// App-shell cache only. Nothing from the health vault, training domain or
// audit trail is ever written to the Cache API.
if (url.pathname.startsWith('/api/')) return   // never cache API traffic
```

Network-first with cache fallback, `index.html` as the offline fallback.

---

## Android specifics

| Item | Detail |
| --- | --- |
| App ID | `za.co.synaptix.app` (debug: `.debug` suffix, so both can coexist) |
| Min SDK | 23 · Compile/Target 35 |
| AGP | 8.7.2 · Gradle 8.11.1 |
| **JDK 21 required** | `capacitor.build.gradle` sets `sourceCompatibility VERSION_21`. Not 17. |
| `FLAG_SECURE` | Set in `MainActivity.java` - blocks screenshots and task-switcher thumbnails |
| Release signing | Reads `android/keystore.properties` if present; absent, release stays unsigned and debug is unaffected |
| APK reporter | A Gradle `doLast` prints the absolute path and copies the APK to the project root |

### Vendored Capacitor modules - important

Capacitor normally points Gradle at library projects **inside `node_modules`**:

```groovy
project(':capacitor-android').projectDir = new File('../node_modules/@capacitor/android/capacitor')
```

`node_modules` is not committed, so any machine without `npm install` fails with a wall of `No matching variant of project :capacitor-* ... No variants exist`, which explains nothing.

Fixed by **vendoring**. `android/capacitor-modules/` holds committed copies of all five modules (~700 KB of Java source), and `android/settings.gradle` prefers them:

```groovy
if (vendored.exists())        apply from: vendored
else if (nodeModules.exists()) apply from: 'capacitor.settings.gradle'
else                           throw new GradleException("...npm install...")
```

**`android/` is therefore self-contained.** Open it in Android Studio and press Run - no Node, no npm.

Refresh after adding or upgrading a plugin:

```bash
npm run vendor:capacitor      # npm run sync does this automatically
```

---

## iOS specifics

| Item | Detail |
| --- | --- |
| Requirements | macOS, Xcode 16+, CocoaPods, Apple Developer account for device installs |
| `contentInset` | `always` |
| App-bound domains | `limitsNavigationsToAppBoundDomains: true` |
| Usage strings | Motion, Face ID, microphone - each explains the actual purpose |
| Full screen | `UIRequiresFullScreen` |
| Screenshot protection | **Not implemented.** No `FLAG_SECURE` equivalent; needs a secure-overlay technique in `AppDelegate.swift`. |

---

## Tooling added

| Script | Purpose |
| --- | --- |
| `npm run doctor` | Checks Node, JDK, SDK, API 35, `local.properties`, Capacitor modules, wrapper, devices, iOS tooling - with the fix next to each failure |
| `npm run setup:android` | Finds the SDK, escapes the Windows path correctly, writes `local.properties` |
| `npm run apk` | Build -> locate -> copy to project root -> print install commands |
| `npm run apk:where` | Locate without building |
| `npm run vendor:capacitor` | Refresh the vendored Android modules |
| `npm run reset:ide` | Clear `.idea` / `.gradle` state when the IDE gets confused |
| `npm run fix:android` | `npm install && npm run sync && npm run setup:android` |
| `scripts/gradle.mjs` | Cross-platform wrapper runner - `gradlew.bat` on Windows, `./gradlew` elsewhere |
| `.github/workflows/android.yml` | Builds a debug APK on GitHub runners - zero local tooling |

Each exists because a specific failure was hit during setup. See [07-CHANGELOG](07-CHANGELOG.md).

---

## Before shipping

1. `localStorage` -> `@capacitor/preferences` (EncryptedSharedPreferences / Keychain) -> server-side.
2. Certificate pinning once an API exists.
3. Jailbreak / root detection.
4. iOS screenshot protection.
5. Biometric step-up wired to Face ID / fingerprint.
6. App Store and Play data-safety declarations. Apple scrutinises anything resembling symptom assessment - the Neutralizer's framing as reassurance rather than diagnosis will matter at review. Budget time for it.
