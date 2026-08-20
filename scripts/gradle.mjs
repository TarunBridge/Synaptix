#!/usr/bin/env node
/**
 * Cross-platform Gradle wrapper runner.
 *
 * npm scripts execute through cmd.exe on Windows, where "./gradlew" is not a
 * valid command — it must be "gradlew.bat". This picks the right one so the
 * same npm script works on Windows, macOS and Linux.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ANDROID = resolve(import.meta.dirname, '..', 'android')

if (!existsSync(ANDROID)) {
  console.error('android/ not found. Run "npm run sync" first.')
  process.exit(1)
}

if (!existsSync(join(ANDROID, 'local.properties'))) {
  console.error('\nandroid/local.properties is missing — Gradle will fail with "SDK location not found".')
  console.error('Fix it with:  npm run setup:android\n')
  process.exit(1)
}

const isWin = process.platform === 'win32'
const wrapper = isWin ? 'gradlew.bat' : './gradlew'
const args = process.argv.slice(2)

const child = spawn(wrapper, args, {
  cwd: ANDROID,
  stdio: 'inherit',
  shell: isWin,
})

child.on('exit', (code) => process.exit(code ?? 1))
