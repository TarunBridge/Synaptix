#!/usr/bin/env node
/**
 * Release consistency check.
 *
 * The version lives in five places and they drift. The README announced
 * v2.5.0 while the app was on v2.12.3 - about forty releases - because the
 * routine updated package.json and version.ts and nothing checked the rest.
 *
 * This reads every one of them and fails loudly when they disagree. It also
 * checks that the files the docs promise actually exist, that no file we
 * deliberately deleted has crept back, and that the migrations are a
 * contiguous numbered run.
 *
 *     npm run verify
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const problems = []
const notes = []

const ok   = (m) => console.log(`  \x1b[32mok\x1b[0m    ${m}`)
const bad  = (m) => { problems.push(m); console.log(`  \x1b[31mFAIL\x1b[0m  ${m}`) }
const warn = (m) => { notes.push(m);    console.log(`  \x1b[33mwarn\x1b[0m  ${m}`) }

// ── 1. One version, five places ─────────────────────────────
console.log('\nVersion consistency')
const pkg = JSON.parse(read('package.json')).version
const appVersion = read('src/lib/version.ts').match(/APP_VERSION\s*=\s*'([^']+)'/)?.[1]
const readme = read('README.md').match(/^\*\*Version ([\d.]+)\*\*/m)?.[1]
const changelog = read('CHANGELOG.md').match(/^## v([\d.]+)/m)?.[1]

const where = { 'package.json': pkg, 'src/lib/version.ts': appVersion, 'README.md': readme,
                'CHANGELOG.md (newest entry)': changelog }
for (const [file, found] of Object.entries(where)) {
  if (!found) bad(`${file}: no version found`)
  else if (found !== pkg) bad(`${file}: ${found}, expected ${pkg}`)
  else ok(`${file}: ${found}`)
}

// Docs that state which release they were written against.
for (const f of ['docs/handover/TEAM-GUIDE.md', 'docs/handover/code-tour.html']) {
  if (!existsSync(join(ROOT, f))) { bad(`${f} is missing`); continue }
  const stated = read(f).match(/[Ww]ritten against v([\d.]+)/)?.[1]
  if (!stated) warn(`${f}: no "written against" line to check`)
  else if (stated !== pkg) bad(`${f}: written against v${stated}, repo is v${pkg}`)
  else ok(`${f}: v${stated}`)
}

// ── 2. Files the docs promise ───────────────────────────────
console.log('\nPromised files')
for (const f of [
  'README.md', 'CHANGELOG.md', 'BUILD.md',
  'docs/TECH-STACK.md', 'docs/GIT-WORKFLOW.md', 'docs/UPDATING.md', 'docs/REVIEW-DESK.md',
  'docs/PASSWORD-RECOVERY.md', 'docs/TESTER-SETUP.md', 'docs/NOTIFICATIONS.md',
  'docs/LEADERBOARDS.md', 'docs/DEMO-ACCOUNTS.md', 'docs/DEMO-ORDER-FLOW.md',
  'docs/handover/TEAM-GUIDE.md', 'docs/handover/LEARNING-PLAN.md',
  'docs/handover/code-tour.html', 'docs/handover/Synaptix-presentation.pptx',
  'supabase/tests/adversarial.sql', 'supabase/tests/shim.sql', 'supabase/tests/run.sh',
  'scripts/update-from-zip.ps1', 'scripts/vendor-capacitor.mjs', 'scripts/check-gradle.mjs',
  'build-apk.ps1', 'scripts/apk.mjs',
  'android/app/src/main/assets/capacitor.plugins.json',
  'assets/brand/synaptix-logo.png',
]) existsSync(join(ROOT, f)) ? ok(f) : bad(`${f} is missing`)

// ── 3. Deleted things that must stay deleted ────────────────
console.log('\nRemoved code has not returned')
for (const f of [
  'src/components/SidePanel.tsx',      // desktop inspector, v2.10.4
  'src/lib/auth/deviceLock.ts',        // biometrics, v2.9.1
  'public/sw.js',                      // PWA, v2.10.4
  'public/manifest.webmanifest',
  'scripts/doctor.mjs', 'scripts/layout', 'scripts/reset-ide.mjs',
  'ios',
]) existsSync(join(ROOT, f)) ? bad(`${f} is back - it was deliberately removed`) : ok(`${f} absent`)

// A stale splash.png beside splash.jpg breaks mergeDebugResources.
const res = join(ROOT, 'android/app/src/main/res')
if (existsSync(res)) {
  const clashes = readdirSync(res)
    .filter((d) => d.startsWith('drawable'))
    .filter((d) => existsSync(join(res, d, 'splash.png')) && existsSync(join(res, d, 'splash.jpg')))
  clashes.length
    ? bad(`splash.png and splash.jpg both present in: ${clashes.join(', ')} - Gradle will refuse to merge`)
    : ok('no duplicate splash resources')
}

// ── 4. Migrations are a contiguous run ──────────────────────
console.log('\nDatabase migrations')
const migs = readdirSync(join(ROOT, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort()
let expected = 1
for (const m of migs) {
  const n = Number(m.slice(0, 4))
  if (n !== expected) bad(`expected migration ${String(expected).padStart(4, '0')}, found ${m}`)
  expected = n + 1
}
ok(`${migs.length} migrations, ${migs[0]} to ${migs.at(-1)}`)

// The README documents each migration in a table. It listed five while ten
// existed, because adding a migration and describing it are two separate
// habits and only one of them is forced by the build.
const readmeText = read('README.md')
const undocumented = migs.filter((m) => !readmeText.includes(m))
undocumented.length
  ? bad(`README.md does not document: ${undocumented.join(', ')}`)
  : ok('README.md documents every migration')

// ── 5. Native version follows package.json ──────────────────
console.log('\nAndroid build')
const gradle = read('android/app/build.gradle')
gradle.includes('appVersionName') && gradle.includes('appVersionCode')
  ? ok('versionName and versionCode are read from package.json')
  : bad('android/app/build.gradle no longer derives the version from package.json')
gradle.includes('archivesName')
  ? ok('APK is named after the app and version')
  : warn('APK will be named app-debug.apk')

// ── Result ──────────────────────────────────────────────────
console.log('')
if (problems.length) {
  console.log(`\x1b[31m${problems.length} problem(s) to fix before tagging a release.\x1b[0m\n`)
  process.exit(1)
}
console.log(`\x1b[32mEverything consistent at v${pkg}.\x1b[0m${notes.length ? ` ${notes.length} note(s).` : ''}\n`)
