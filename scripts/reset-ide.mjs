#!/usr/bin/env node
/**
 * Clears IDE and Gradle state for the Android project.
 *
 * Opening the same folder in both IntelliJ IDEA and Android Studio — or opening
 * the wrong folder once — leaves conflicting .idea/ and .gradle/ metadata behind.
 * That is the usual cause of "Task 'wrapper' not found in project ':app'",
 * phantom modules, and a permanently greyed-out Build menu.
 *
 * None of what this deletes is source. It is all regenerated on the next open.
 *
 *   npm run reset:ide
 */
import { existsSync, rmSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

const targets = [
  '.idea',
  'android/.idea',
  'android/.gradle',
  'android/local.properties',
  'android/app/.gradle',
  'android/build',
  'android/app/build',
  'android/capacitor-cordova-android-plugins/build',
  'android/synaptix.iml',
  'android/app/app.iml',
]

console.log('\nClearing IDE and Gradle state…\n')

let removed = 0
for (const t of targets) {
  const p = join(ROOT, t)
  if (!existsSync(p)) continue
  try {
    rmSync(p, { recursive: true, force: true })
    console.log(`  \x1b[2mremoved\x1b[0m  ${relative(ROOT, p)}`)
    removed++
  } catch (e) {
    console.log(`  \x1b[33mlocked\x1b[0m   ${relative(ROOT, p)} — close the IDE and retry`)
  }
}

console.log(removed ? `\n${removed} item(s) cleared.` : '\nNothing to clear — already clean.')

console.log(`
Now, in order:

  1. Close Android Studio AND IntelliJ IDEA completely.
  2. npm run setup:android        (rewrites local.properties)
  3. npm run sync                 (rebuilds the web bundle into the native shell)
  4. Open ONLY  ${join(ROOT, 'android')}
     — the android folder itself, not the repo root, not android/app.
  5. Let the Gradle sync finish before touching the Build menu.

Or skip the IDE entirely:  npm run apk
`)
