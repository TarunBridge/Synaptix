# Building and installing Synaptix

Short answer to your question:

- **What you had before** was a web app. It ran in a browser and could not be compiled or installed.
- **What you have now** is the same codebase wrapped with Capacitor, so it produces a **real Android APK/AAB and a real iOS app** - plus a PWA install path that needs no build tooling at all.
- **Yes, it works on both Android and iOS**, from one codebase. There is one genuine platform difference, on haptics - details in the capability matrix below. Read that section; it affects Surgeon's Edge.

---

## Three ways to get it on a device

| Route | Effort | Cost | Real haptics | Best for |
| --- | --- | --- | --- | --- |
| **A. PWA - Add to Home Screen** | 2 minutes, no tooling | Free | Android only | Testing today, demos, user feedback |
| **B. Native Android** | ~30 min setup | Free | Yes | Real device testing, Play Store |
| **C. Native iOS** | ~45 min setup | R1,800/yr Apple account | Yes (Taptic Engine) | Real device testing, App Store |

Start with A today. Move to B and C when you need the Taptic Engine and store distribution.

---

## Route A - Install as a PWA (no build tools)

The app already ships a web manifest, service worker, icons and standalone display mode. On a phone it drops the desktop phone-frame and goes full-bleed with safe-area insets.

**Requirement: HTTPS.** Service workers, WebCrypto, WebAuthn and iOS motion access all refuse to run otherwise. `localhost` is exempt.

Publish the `dist/` folder anywhere with HTTPS:

```bash
npm install
npm run build
# then deploy dist/ - Netlify drop, Vercel, Cloudflare Pages, Firebase Hosting, S3+CloudFront
```

Then on the phone:

- **Android / Chrome** - open the URL -> menu -> *Install app* (or an automatic install prompt).
- **iOS / Safari** - open the URL -> Share -> *Add to Home Screen*. Must be Safari; Chrome on iOS cannot install PWAs.

You get a home-screen icon, no browser chrome, and offline app-shell loading.

### To test on your phone right now over your local network

```bash
npm run dev -- --host
```

Visit `http://<your-laptop-ip>:5173` on a phone on the same Wi-Fi. Note this is **HTTP**, so the service worker and iOS motion access will not work - the UI is fully browsable, the sensors are not. Use a tunnel if you need HTTPS quickly:

```bash
npx localtunnel --port 5173     # or: ngrok http 5173
```

---

## Route B - Native Android

### Check what you're missing first

```bash
npm install
npm run doctor
```

This reports Node, JDK, Android SDK, API 35, `local.properties`, connected devices and iOS tooling - with the exact fix next to anything that fails. Run it before Gradle, not after.

### Requirements

- **JDK 21** - [Temurin](https://adoptium.net/temurin/releases/?version=21). Not 17: Capacitor 7 compiles against Java 21 (`android/app/capacitor.build.gradle`), and Android Studio's bundled JDK is often older. Set it under **Settings -> Build Tools -> Gradle -> Gradle JDK**.
- **Android SDK with API 35**
- **Android Studio** is the easiest way to get the SDK - it bundles and manages it. [Download](https://developer.android.com/studio)

> **IntelliJ IDEA does not include the Android SDK.** Only Android Studio does. IntelliJ can open and build the project perfectly well, but the SDK has to be installed separately - see the troubleshooting section below.

### Building in Android Studio - the correct sequence

**Once, after downloading the project:**

```bash
cd path/to/synaptix
npm install
npm run setup:android     # writes android/local.properties
npm run sync:web          # builds the UI into the native project
```

**Then, every time:**

1. Open **`synaptix/android`** in Android Studio - that folder, not the repo root
2. Wait for Gradle sync to finish (progress bar, bottom right)
3. Pick your device in the toolbar dropdown
4. Press **Run ▶**, or **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**

Gradle now rebuilds the web bundle for you before compiling, so step 3 of the
one-time setup is a safety net rather than a requirement - provided Android
Studio can find npm. See below if it cannot.

**Confirm what installed.** Open **Profile**, scroll to the bottom:

```
Synaptix v2.0.0 · build 2026-08-22 00:08 UTC
```

If that timestamp is older than your build, the APK is stale.

### `CreateProcess error=2` - npm.cmd not found

Android Studio is usually launched from a shortcut created before Node was
installed, so it inherits an environment where `npm` does not resolve. The
build no longer fails because of this - it searches the standard install
locations as well as `PATH`, and if it still cannot find npm it warns loudly
and packages the existing bundle rather than blocking you.

Three ways to resolve it properly, easiest first:

**1. Sync by hand before building.** Always works, no configuration:

```bash
npm run sync:web
```

Then build in Android Studio as normal.

**2. Restart Android Studio.** If you installed Node *after* the IDE was open -
or after it was last launched - it has not picked up the new `PATH`. Close it
fully and reopen. On Windows, sign out and back in if that alone does not help.

**3. Install Node.js** from [nodejs.org](https://nodejs.org) if it is not
installed at all. Use the default location so the search finds it.

### Building from the command line instead

Sidesteps IDE environment issues entirely:

```bash
npm run apk          # debug APK, then prints its path
npm run apk:release  # release APK, signed if keystore.properties exists
```

### Build

The Capacitor modules are vendored### No local tooling at all - build in the cloud

`.github/workflows/android.yml` builds an installable debug APK on GitHub's runners. Push the repo, open **Actions -> Android APK -> Run workflow**, wait about four minutes, download the APK from **Artifacts**, and sideload it.

Nothing to install locally. Worth using if you'd rather not put 10 GB of Android Studio on the machine just to get a build onto a phone.

**Signing for release** - generate a keystore, then reference it in `android/app/build.gradle`:

```bash
keytool -genkey -v -keystore synaptix-release.keystore \
  -alias synaptix -keyalg RSA -keysize 4096 -validity 10000
```

Never commit the keystore or its passwords. Put them in `android/keystore.properties` and gitignore it.

---

## Route C - Native iOS

**Requirements that cannot be worked around:**
- A **Mac**. Xcode does not exist for Windows or Linux. Options if you don't have one: a Mac mini, MacStadium/Scaleway Mac cloud rental, or a CI service like Codemagic, Bitrise or GitHub Actions macOS runners.
- **Xcode 16+** and **CocoaPods** (`sudo gem install cocoapods`).
- An **Apple Developer account** - R1,800/year - for installing on a physical device or shipping to TestFlight. A free account allows a 7-day sideload for testing.

```bash
npm install
npm run ios            # builds, syncs, opens Xcode
```

In Xcode: select your team under *Signing & Capabilities*, pick your device, press **Run ▶**.

For testers, archive and upload to **TestFlight** rather than sideloading - it's far less painful.

---

## Capability matrix - the honest version

| Capability | Android browser | Android PWA | Android native | iOS Safari | iOS PWA | iOS native |
| --- | --- | --- | --- | --- | --- | --- |
| Full UI, all flows | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| WebCrypto (password/OTP hashing) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Motion + gyroscope | ✅ | ✅ | ✅ | ⚠️ tap to allow | ⚠️ tap to allow | ✅ |
| **Haptics - the POP effect** | ✅ | ✅ | ✅ | ❌ **never** | ❌ **never** | ✅ Taptic |
| Passkeys / WebAuthn | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Push notifications | ✅ | ✅ | ✅ | ❌ | ⚠️ iOS 16.4+ installed only | ✅ |
| Background audio capture | ⚠️ | ⚠️ | ✅ | ❌ | ❌ | ✅ |
| Blocks OS screenshots of health data | ❌ | ❌ | ✅ FLAG_SECURE | ❌ | ❌ | ⚠️ needs work |

### The one thing you should actually care about

**`navigator.vibrate` does not exist in Safari on iOS and Apple has shown no intention of adding it.** No polyfill, no workaround, no permission to request.

That means the Pop Effect, the layered-resistance haptic bed and the tissue-resistance feedback - the sensory core of Surgeon's Edge - are **silent on any iPhone unless you ship the native build**. On an iPhone PWA, a trainee gets the visual "PRECISION HIT" and nothing under their fingers.

This is handled rather than left to fail quietly:

- `src/lib/platform.ts` routes haptics through the Capacitor Haptics plugin when native (real Taptic Engine, better than `vibrate` ever was) and falls back to `navigator.vibrate` on the web.
- The Sensor Preparation screen now detects the case and tells the user plainly: *"iOS browsers cannot produce haptics. Install the native build for Taptic feedback."*
- It also shows which platform and build type it's running on, so a tester can never misreport a silent iPhone as a bug.

**Product decision needed:** if iOS trainees matter, native iOS is not optional, it's a requirement. Worth deciding before anyone invests further in haptic design.

---

## What I changed to make this work

| File | Change |
| --- | --- |
| `capacitor.config.ts` | App ID `za.co.synaptix.app`, HTTPS scheme in both WebViews so WebCrypto/WebAuthn stay in a secure context, WebView debugging off for release |
| `src/lib/platform.ts` | New. Single funnel for native vs web: haptics, motion permission, status bar, service worker, capability reporting |
| `src/lib/training.ts` | Haptics now delegate to the platform layer; sensor probe distinguishes *unavailable* from *permission not yet granted* |
| `src/screens/Train.tsx` | Sensor Prep handles the iOS tap-to-allow gesture, warns about missing haptics, reports the running platform |
| `src/styles.css` | Phone frame is now desktop-only. Real devices render full-bleed with safe-area insets, no tap highlight, no accidental text selection |
| `index.html` | Manifest, apple-touch-icon, standalone meta, `noindex`/`no-referrer` |
| `public/manifest.webmanifest`, `public/sw.js` | PWA install + app-shell cache. **The service worker never caches health data** - shell assets only, and `/api/` is explicitly excluded |
| `public/icons/*` | Generated icon set - 192, 512, maskable, apple-touch, splash |
| `MainActivity.java` | `FLAG_SECURE` - keeps lab results and credential documents out of the Android task-switcher thumbnail and blocks screenshots |
| `ios/App/App/Info.plist` | Motion, Face ID and microphone usage strings, written to explain the actual purpose |
| `package.json` | `npm run android` / `ios` / `android:apk` / `android:bundle` / `sync` |

---

## Before this goes near a real user

The prototype persists to `localStorage`. That is correct for a prototype and **wrong for a shipping health app** - it is readable by any script in the WebView and survives in plaintext on disk.

Ordered by how much they matter:

1. **Move persistence off `localStorage`.** Use `@capacitor/preferences` backed by Android EncryptedSharedPreferences and the iOS Keychain - already installed, needs wiring in `src/lib/store.ts`.
2. **Move all of it server-side.** Health data should not live on the device beyond a cache. This is the real fix; item 1 is the stopgap.
3. **Certificate pinning** on the API once one exists.
4. **Jailbreak/root detection** before handling real patient data.
5. **iOS screenshot protection** - there is no `FLAG_SECURE` equivalent; it needs a secure-overlay technique in `AppDelegate.swift`.
6. **Biometric step-up** - wire the existing step-up gate to Face ID / fingerprint instead of the simulated confirm.
7. **App Store / Play health-data declarations** - both stores require a privacy manifest and data-safety form. Apple additionally scrutinises anything resembling symptom assessment; the Neutralizer's framing as reassurance rather than diagnosis will matter at review. Budget review time.

---

## Quick reference

```bash
npm install            # once
npm run dev            # browser, hot reload
npm run dev -- --host  # test from a phone on your Wi-Fi
npm run build          # production build -> dist/
npm run sync           # build + push into the native projects
npm run android        # open in Android Studio
npm run ios            # open in Xcode (Mac only)
npm run android:apk    # debug APK you can sideload
```

Run `npm run sync` after **every** web change, otherwise the native shells keep serving the previous build. That is the single most common Capacitor mistake.

---

## Troubleshooting

### `SDK location not found. Define a valid SDK location with an ANDROID_HOME environment variable or by setting the sdk.dir path in your project's local properties file`

**This is not a problem with the project.** Gradle needs to know where the Android SDK lives on *your* machine. That path is stored in `android/local.properties`, which is deliberately **not committed** - it is machine-specific, and committing it breaks the build for everyone else. Every fresh clone hits this until the file is generated.

There are two separate things it can mean:

**1. You have the SDK, the file just isn't written yet.**

```bash
npm run setup:android
```

It searches the standard locations, escapes the Windows path correctly, and writes the file. Then rebuild.

**2. You don't have the SDK at all.** This is the likely one if you're on IntelliJ IDEA - IntelliJ does not ship it.

Pick one:

- **Install Android Studio** - [developer.android.com/studio](https://developer.android.com/studio). Run it once and let "SDK Components Setup" finish. Then `npm run setup:android`. You can keep using IntelliJ afterwards; you just needed Android Studio to install the SDK. (~10 GB)
- **Command-line tools only** - [same page, "Command line tools only"](https://developer.android.com/studio#command-tools). Unzip to `C:\Android\Sdk\cmdline-tools\latest`, then:
  ```
  sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"
  ```
  Then `npm run setup:android`. (~600 MB)
- **Build in the cloud** - use the GitHub Actions workflow above and install nothing.

**Writing the file by hand instead.** Create `android/local.properties`:

```properties
sdk.dir=C\:\\Users\\Tarun\\AppData\\Local\\Android\\Sdk
```

The escaping is not optional - this is a Java `.properties` file, where `\` is an escape character. `C:\Users\...` unescaped will fail in a way that looks identical to the SDK being absent. There is a copyable template at `android/local.properties.example`.

### `Deprecated Gradle features were used in this build, making it incompatible with Gradle 9.0`

**Ignore this.** It's a warning, not the failure - it appears whether or not the build succeeds. It comes from the Android Gradle Plugin, not from our code, and will clear when Capacitor ships an AGP 9 compatible template. Nothing to do.

### `Unsupported class file major version` / `Android Gradle plugin requires Java 17`

Your JDK is too old, or IntelliJ is pointing at the wrong one. Install JDK 21, then in IntelliJ: **File -> Settings -> Build, Execution, Deployment -> Build Tools -> Gradle -> Gradle JDK** and select it. `npm run doctor` prints the version Gradle will actually use.

### The app builds but installs an old version of the UI

**This was a real trap, and it is now fixed - but here is what was happening.**

The app's interface is the web bundle. Gradle knows nothing about it; it simply
zips whatever is sitting in:

```
android/app/src/main/assets/public
```

That folder is **gitignored by Capacitor's own template**, so it is missing on a
fresh clone and stale on a working copy. Android Studio's Run button packaged it
without complaint, so a stale UI looked exactly like a build that had silently
failed.

**Now the Gradle build refreshes it for you.** A `syncWebAssets` task runs
`npm run sync:web` before compilation, so the Run button cannot package an old
bundle. If npm is missing it fails with an explanation rather than quietly
shipping stale assets.

To skip it - in CI, or when you have already synced by hand:

```bash
./gradlew assembleDebug -PskipWebBuild
```

**Confirming what is on the phone.** Open **Profile** and scroll to the bottom:

```
Synaptix v2.0.0 · build 2026-08-21 21:57 UTC
```

That stamp is baked in at build time. If it does not match your last build, the
APK is stale - no guesswork.

Doing it manually is still just:

```bash
npm run sync        # full: build, cap sync, re-vendor plugins
npm run sync:web    # quick: build and copy web assets only
```

### `./gradlew is not recognized as an internal or external command` (Windows)

Already fixed - the npm scripts now go through `scripts/gradle.mjs`, which picks `gradlew.bat` on Windows and `./gradlew` elsewhere. If you're invoking Gradle directly in PowerShell, use `.\gradlew.bat assembleDebug`.

### Gradle sync hangs or fails on first open

First run downloads Gradle 8.11.1 and the whole dependency graph - several hundred MB. Let it finish. If it fails partway, `npm run android:clean` and retry.

### Which folder do I open in the IDE?

Open **`synaptix/android`**, not the repository root. The root is a Node project; Gradle only understands the `android` folder.

### "Generate Signed Bundle / APK" is greyed out, or the build produced no APK

Two separate things, and it's usually the first:

**1. "Build" in Android Studio does not mean "make an APK".**

`Build -> Make Project` (Ctrl+F9) compiles sources and stops. It never packages an APK. The menu item you want is:

```
Build -> Build Bundle(s) / APK(s) -> Build APK(s)
```

That one is different from *Generate Signed Bundle / APK*, which is for **release** builds and needs a keystore - that's why it can look unavailable.

**2. Greyed out means Gradle sync hasn't finished successfully.**

Android Studio only enables those menu items once it recognises an Android application module. If sync failed - which it would have, while `local.properties` was missing - the whole Build menu stays inert. After `npm run setup:android`, force a re-sync:

```
File -> Sync Project with Gradle Files
```

Wait for the progress bar at the bottom to finish. Also confirm you opened `synaptix/android` and not the repo root, and that the run-configuration dropdown in the toolbar says **app**. If it says nothing, the module wasn't detected.

### `Could not resolve project :capacitor-android` / `No variants exist`

You'll see a block of these, one per Capacitor plugin - `:capacitor-android`, `:capacitor-app`, `:capacitor-haptics`, `:capacitor-preferences`, `:capacitor-status-bar`.

**Cause: those Gradle subprojects live inside `node_modules`, which isn't committed.**

Capacitor generates this in `android/capacitor.settings.gradle`:

```groovy
project(':capacitor-android').projectDir = new File('../node_modules/@capacitor/android/capacitor')
```

With `node_modules` absent, Gradle includes five projects that have no build file. They produce no artifacts, so `:app` can't resolve them. "No variants exist" is Gradle's opaque way of saying *"that project is empty."*

**This is now fixed permanently - the modules are vendored.**

`android/capacitor-modules/` contains committed copies of all five (about 700 KB of Java source), and `android/settings.gradle` prefers them over `node_modules`. The Android project is self-contained: open `android/` in Android Studio and press Run. No Node, no npm, no command order to remember.

**If you are still seeing this error, your copy of the project predates the fix.** Re-download the project, then open `synaptix/android`. Confirm you have the fix by checking that `android/capacitor-modules/` exists.

Refresh the vendored copies after adding or upgrading a Capacitor plugin:

```bash
npm run vendor:capacitor
```

`npm run sync` does it automatically.

<details>
<summary>Doing it manually inside Android Studio, without re-downloading</summary>

1. **View -> Tool Windows -> Terminal** (Alt+F12)
2. If the prompt is in `...\synaptix\android`, go up one level: `cd ..`
3. `npm install`
4. **File -> Sync Project with Gradle Files**

This restores `node_modules` so the original `capacitor.settings.gradle` paths resolve. It requires [Node.js](https://nodejs.org) on PATH - restart Android Studio after installing it, or the terminal won't see it.
</details>

### `Task 'wrapper' not found in project ':app'`

The `wrapper` task exists **only on the Gradle root project**. There is no `:app:wrapper` and there never will be. Seeing this means your IDE has linked the wrong folder as the Gradle root, or is carrying stale project metadata.

Almost always one of these:

**1. You opened the wrong folder.** The Gradle root is the folder containing `settings.gradle` and `gradlew` - that is `synaptix/android`. Not the repo root, not `android/app`.

**2. You opened the project in both IntelliJ IDEA and Android Studio.** They write incompatible `.idea/` metadata to the same folder, and the second one to open inherits a broken module graph. This is the most common cause when the error appears out of nowhere on a project that built fine before.

**3. IntelliJ is configured to run the wrapper task to resolve the distribution.** Settings -> **Build, Execution, Deployment -> Build Tools -> Gradle**, set *Use Gradle from* to **`gradle-wrapper.properties` file** - not *Gradle wrapper task configuration*.

**Fix all three at once:**

```bash
npm run reset:ide
```

That clears `.idea/`, `.gradle/`, stale `.iml` files and build output - none of it is source, all of it regenerates. Then follow the steps it prints: close both IDEs, `npm run setup:android`, `npm run sync`, and reopen **only** `synaptix/android`.

If you have both IDEs installed, pick one for this project and stay with it. **Android Studio** is the right choice - it's IntelliJ with the Android tooling already wired up, and its Gradle integration for Android is the one Google actually tests.

You should never need to run `wrapper` yourself. The wrapper is already committed. The task you want is `assembleDebug`.

### `Using flatDir should be avoided because it doesn't support any meta-data formats`

**Ignore it.** It's a warning, not an error, and the build succeeds regardless.

It comes from Capacitor's generated Gradle files - `app/build.gradle` and `capacitor-cordova-android-plugins` both declare a `flatDir` repository so that Cordova plugins shipping raw `.aar` files can be picked up. This project uses no Cordova plugins, so the directory is empty and nothing is resolved from it. Removing the block would be undone by the next `cap sync`, so it stays.

### Build succeeded but I can't find the APK

It's here:

```
android\app\build\outputs\apk\debug\app-debug.apk
```

**Android Studio hides that folder from you.** The Project panel defaults to the **Android** view, which filters out `build/` entirely - so the file exists, you just can't see it.

To reveal it: the dropdown at the top-left of the Project panel says **Android**; change it to **Project**. Now expand `app -> build -> outputs -> apk -> debug`. Right-click the `.apk` -> **Open In -> Explorer**.

Other ways to get to it:
- **View -> Tool Windows -> Notifications** - the "APK(s) generated successfully" entry has a **locate** link that survives after the popup fades.
- **Build -> Analyze APK...** - the file picker opens in the output directory.

**Also check you built the right thing.** `Build -> Make Project` (Ctrl+F9) compiles and stops; it never packages an APK. You need:

```
Build -> Build Bundle(s) / APK(s) -> Build APK(s)
```

**This is now handled for you.** Every `assembleDebug` / `assembleRelease` prints the absolute path in the Build output panel and drops a copy at the top of the project as `synaptix-debug.apk`, next to `package.json`. Sync Gradle once after updating and you'll see it on the next build:

```
  ============================================================
   APK READY  (4.2 MB)

   C:\...\synaptix\android\app\build\outputs\apk\debug\app-debug.apk
   copied to:
   C:\...\synaptix\synaptix-debug.apk

   Install over USB:  adb install -r "..."
  ============================================================
```

### Just give me the APK file

Skip the IDE entirely:

```bash
npm run apk
```

Builds it, finds it, and copies it to the project root as `synaptix-debug.apk` with the install commands printed. Android Studio buries the output five directories deep and its success balloon vanishes after a few seconds.

Already built one and just want the path?

```bash
npm run apk:where
```

The canonical location is:

```
android/app/build/outputs/apk/debug/app-debug.apk
```

If you built at any point - including pressing **Run ▶** - that file probably already exists.

### Installing the APK on the phone

- **Over USB:** `adb install -r synaptix-debug.apk`
- **No cable:** email it to yourself, or put it in Google Drive / WhatsApp, open it on the phone, and allow *Install unknown apps* for whichever app you opened it from.

Android will warn that it's from an unknown developer. Expected for an unsigned debug build.

### Debug vs release APK

| | Debug | Release |
| --- | --- | --- |
| Command | `npm run apk` | `npm run apk:release` |
| Signing | Auto, throwaway key | Your keystore, required |
| Installs by sideload | Yes | Yes, once signed |
| Play Store | No | Yes (use `npm run android:bundle` for the AAB) |
| Package name | `za.co.synaptix.app.debug` | `za.co.synaptix.app` |

Debug builds carry a `.debug` package suffix so both can sit on one handset at the same time.

For a release build, create `android/keystore.properties` from `keystore.properties.example`:

```bash
keytool -genkey -v -keystore synaptix-release.jks \
  -alias synaptix -keyalg RSA -keysize 4096 -validity 10000
```

Back that `.jks` file up somewhere permanent. Lose it and you can never publish an update to the same Play listing - there is no recovery process.
