#!/usr/bin/env node
/**
 * Checks everything the native builds need, and says plainly what is missing.
 * Run:  npm run doctor
 */
import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const os = platform()
const home = homedir()

const ok = (m, d = '') => console.log(`  \x1b[32m✔\x1b[0m ${m}${d ? `  \x1b[2m${d}\x1b[0m` : ''}`)
const bad = (m, fix) => { console.log(`  \x1b[31m✘\x1b[0m ${m}`); if (fix) console.log(`      \x1b[33m→ ${fix}\x1b[0m`); failed++ }
const warn = (m, fix) => { console.log(`  \x1b[33m!\x1b[0m ${m}`); if (fix) console.log(`      \x1b[2m→ ${fix}\x1b[0m`) }

let failed = 0

function sh(cmd) {
  try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return null }
}

console.log('\n\x1b[1mSYNAPTIX — environment check\x1b[0m')
console.log(`  platform: ${os}\n`)

// ── Web toolchain ────────────────────────────────────────────
console.log('\x1b[1mWeb\x1b[0m')
const node = process.versions.node
const major = Number(node.split('.')[0])
if (major >= 20) ok('Node.js', `v${node}`)
else bad(`Node.js v${node} is too old`, 'Install Node 20 LTS or newer from https://nodejs.org')

existsSync(join(ROOT, 'node_modules'))
  ? ok('Dependencies installed')
  : bad('node_modules missing', 'npm install')

existsSync(join(ROOT, 'dist'))
  ? ok('Web build present', 'dist/')
  : warn('No web build yet', 'npm run build')

// ── Java ─────────────────────────────────────────────────────
console.log('\n\x1b[1mAndroid\x1b[0m')
const javaRaw = sh('java -version 2>&1') ?? sh('java --version')
if (!javaRaw) {
  bad('Java (JDK) not found on PATH',
    'Install JDK 21: https://adoptium.net/temurin/releases/?version=21')
} else {
  const m = javaRaw.match(/(\d+)(\.\d+)?/)
  const v = m ? Number(m[1]) : 0
  // Capacitor 7 compiles with sourceCompatibility 21 (android/app/capacitor.build.gradle),
  // so the Gradle JDK must be 21 or newer — 17 is not enough.
  if (v >= 21) ok('JDK', `${v}`)
  else bad(`JDK ${v} is too old — Capacitor 7 compiles against Java 21`,
    'Install JDK 21 (https://adoptium.net/temurin/releases/?version=21), then set it in Android Studio: Settings > Build Tools > Gradle > Gradle JDK')
}

// ── Android SDK ──────────────────────────────────────────────
const sdkCandidates = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  os === 'win32' && join(home, 'AppData', 'Local', 'Android', 'Sdk'),
  os === 'darwin' && join(home, 'Library', 'Android', 'sdk'),
  os === 'linux' && join(home, 'Android', 'Sdk'),
].filter(Boolean)

const sdk = sdkCandidates.find((d) =>
  d && existsSync(d) && ['platforms', 'platform-tools', 'cmdline-tools', 'build-tools']
    .some((s) => existsSync(join(d, s))))

if (sdk) {
  ok('Android SDK', sdk)
  existsSync(join(sdk, 'platforms', 'android-35'))
    ? ok('Android API 35')
    : bad('Android API 35 not installed',
        'Android Studio → Settings → Android SDK → tick "Android 15 (API 35)"')
  existsSync(join(sdk, 'platform-tools'))
    ? ok('platform-tools (adb)')
    : warn('platform-tools missing', 'sdkmanager "platform-tools"')
} else {
  bad('Android SDK not found',
    'Install Android Studio (https://developer.android.com/studio), run it once, then: npm run setup:android')
}

// ── Native project + local.properties ────────────────────────
existsSync(join(ROOT, 'android'))
  ? ok('android/ project generated')
  : bad('android/ missing', 'npx cap add android')

const localProps = join(ROOT, 'android', 'local.properties')
if (existsSync(localProps)) ok('android/local.properties')
else bad('android/local.properties missing — this is the "SDK location not found" error',
  'npm run setup:android')

// ── Capacitor native modules (they live in node_modules) ─────
const capModules = [
  ['@capacitor/android', 'capacitor'],
  ['@capacitor/app', 'android'],
  ['@capacitor/haptics', 'android'],
  ['@capacitor/preferences', 'android'],
  ['@capacitor/status-bar', 'android'],
]
const vendorDir = join(ROOT, 'android', 'capacitor-modules')
const vendorGradle = join(ROOT, 'android', 'capacitor-vendored.gradle')

if (existsSync(vendorGradle) && existsSync(join(vendorDir, 'capacitor-android'))) {
  ok('Capacitor Android modules', 'vendored — android/ builds without node_modules')
} else {
  const missingCap = capModules.filter(([pkg, sub]) =>
    !existsSync(join(ROOT, 'node_modules', pkg, sub)))
  if (missingCap.length === 0) {
    warn('Capacitor modules resolved from node_modules, not vendored',
      'npm run vendor:capacitor  — makes android/ self-contained')
  } else {
    bad(`${missingCap.length} Capacitor Android module(s) missing — this is the "No variants exist" error`,
      'npm install && npm run vendor:capacitor')
  }
}

const syncedAssets = join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html')
existsSync(syncedAssets)
  ? ok('Web bundle synced into android/')
  : warn('Web bundle not synced into the native shell', 'npm run sync')

// ── Gradle wrapper + IDE state ───────────────────────────────
const wrapperJar = join(ROOT, 'android', 'gradle', 'wrapper', 'gradle-wrapper.jar')
existsSync(wrapperJar)
  ? ok('Gradle wrapper intact')
  : bad('gradle-wrapper.jar missing', 'cd android && gradle wrapper --gradle-version 8.11.1')

existsSync(join(ROOT, 'android', 'settings.gradle'))
  ? ok('android/settings.gradle present', 'this folder is the Gradle root')
  : bad('android/settings.gradle missing', 'npx cap add android')

if (existsSync(join(ROOT, '.idea')) && existsSync(join(ROOT, 'android', '.idea'))) {
  warn('Two IDE project roots detected (.idea in repo root AND in android/)',
    'This causes "Task \'wrapper\' not found in project \':app\'". Fix: npm run reset:ide')
}

// ── Devices ──────────────────────────────────────────────────
const adb = sdk ? join(sdk, 'platform-tools', os === 'win32' ? 'adb.exe' : 'adb') : null
if (adb && existsSync(adb)) {
  const out = sh(`"${adb}" devices`)
  const devices = out?.split('\n').slice(1).filter((l) => l.trim() && !l.includes('offline')) ?? []
  devices.length
    ? ok(`${devices.length} device/emulator connected`)
    : warn('No device connected', 'Enable USB debugging, or start an emulator')
}

// ── iOS ──────────────────────────────────────────────────────
console.log('\n\x1b[1miOS\x1b[0m')
if (os !== 'darwin') {
  warn('iOS builds require macOS — Xcode does not exist for Windows or Linux',
    'Use a Mac, a cloud Mac (MacStadium / Scaleway), or CI (Codemagic / GitHub Actions macOS runner)')
} else {
  sh('xcodebuild -version') ? ok('Xcode') : bad('Xcode not found', 'Install from the Mac App Store')
  sh('pod --version') ? ok('CocoaPods') : bad('CocoaPods not found', 'sudo gem install cocoapods')
  existsSync(join(ROOT, 'ios')) ? ok('ios/ project generated') : bad('ios/ missing', 'npx cap add ios')
}

// ── Summary ──────────────────────────────────────────────────
console.log('')
if (failed === 0) {
  console.log('\x1b[32m\x1b[1mReady to build.\x1b[0m  npm run android:apk\n')
} else {
  console.log(`\x1b[31m\x1b[1m${failed} thing${failed > 1 ? 's' : ''} to fix first.\x1b[0m Work down the list above.\n`)
  process.exit(1)
}
