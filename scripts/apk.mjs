#!/usr/bin/env node
/**
 * Builds an APK and tells you exactly where it is — because Android Studio's
 * "APK(s) generated successfully" balloon disappears after a few seconds and
 * the output path is buried five directories deep.
 *
 *   npm run apk            debug APK
 *   npm run apk:release    release APK (signed if android/keystore.properties exists)
 *   npm run apk:where      don't build, just find what's already there
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const ANDROID = join(ROOT, 'android')
const OUT = join(ANDROID, 'app', 'build', 'outputs', 'apk')

const arg = process.argv[2] ?? 'debug'
const findOnly = arg === 'where'
const variant = arg === 'release' ? 'release' : 'debug'

function fail(msg, fix) {
  console.error(`\n\x1b[31m✘ ${msg}\x1b[0m`)
  if (fix) console.error(`\x1b[33m  → ${fix}\x1b[0m\n`)
  process.exit(1)
}

if (!existsSync(ANDROID)) fail('android/ not found.', 'npm run sync')
if (!existsSync(join(ANDROID, 'local.properties')))
  fail('android/local.properties is missing — Gradle cannot find your SDK.', 'npm run setup:android')

// ── Build ────────────────────────────────────────────────────
if (!findOnly) {
  const task = variant === 'release' ? 'assembleRelease' : 'assembleDebug'
  console.log(`\n\x1b[1mBuilding ${variant} APK…\x1b[0m  (first run downloads Gradle, be patient)\n`)

  const isWin = process.platform === 'win32'
  const r = spawnSync(isWin ? 'gradlew.bat' : './gradlew', [task, '--no-daemon'], {
    cwd: ANDROID,
    stdio: 'inherit',
    shell: isWin,
  })
  if (r.status !== 0) {
    fail(`Gradle failed (${task}).`, 'Run "npm run doctor" to check your toolchain, then "npm run android:clean".')
  }
}

// ── Locate ───────────────────────────────────────────────────
function findApks(dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...findApks(p))
    else if (entry.name.endsWith('.apk')) out.push(p)
  }
  return out
}

const apks = findApks(OUT).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)

if (apks.length === 0) {
  fail(
    'No APK found.',
    findOnly
      ? 'Nothing has been built yet. Run: npm run apk'
      : 'The build reported success but produced no APK — run "npm run android:clean" and retry.',
  )
}

const newest = apks[0]
const sizeMb = (statSync(newest).size / 1024 / 1024).toFixed(1)

// Copy to the project root so it is trivially findable and draggable.
const friendly = join(ROOT, `synaptix-${variant}.apk`)
try { copyFileSync(newest, friendly) } catch { /* non-fatal */ }

console.log(`
\x1b[32m\x1b[1m✔ APK ready\x1b[0m  ${sizeMb} MB

  \x1b[1m${friendly}\x1b[0m
  \x1b[2m(also at ${newest})\x1b[0m

Install it:

  \x1b[1mOver USB\x1b[0m       adb install -r "${friendly}"
  \x1b[1mNo cable\x1b[0m       email it to yourself, or drop it in Google Drive, then
                  open it on the phone and allow "Install unknown apps"
`)

if (variant === 'release' && !existsSync(join(ANDROID, 'keystore.properties'))) {
  console.log(`\x1b[33m! This release APK is UNSIGNED and will not install.\x1b[0m
  Create android/keystore.properties from keystore.properties.example,
  or just use the debug APK for testing: npm run apk
`)
}

if (apks.length > 1) {
  console.log(`\x1b[2m${apks.length} APKs on disk; showing the newest.\x1b[0m\n`)
}
