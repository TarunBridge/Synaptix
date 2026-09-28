#!/usr/bin/env node
/**
 * Structural sanity check for the Gradle build files.
 *
 * WHY THIS EXISTS
 * ---------------
 * These files are edited programmatically (by vendor-capacitor.mjs, and by
 * hand during maintenance). A mismatched brace does not surface until
 * Gradle parses it, which happens on the developer's machine minutes later
 * and reports as:
 *
 *     Unexpected input: '{ repositories { google() mavenCentral() } }'
 *     > startup failed
 *
 * That error points at the closing line rather than the edit that caused
 * it, and it shipped once already: removing a `configurations.all` block
 * left a stray brace behind in android/build.gradle.
 *
 * Counting braces is crude, but it catches exactly the failure mode that
 * programmatic edits produce, and it costs nothing on every build.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const ANDROID = join(ROOT, 'android')

const files = [
  join(ANDROID, 'build.gradle'),
  join(ANDROID, 'settings.gradle'),
  join(ANDROID, 'variables.gradle'),
  join(ANDROID, 'app', 'build.gradle'),
  join(ANDROID, 'capacitor-vendored.gradle'),
]

const modules = join(ANDROID, 'capacitor-modules')
if (existsSync(modules)) {
  for (const d of readdirSync(modules)) {
    const f = join(modules, d, 'build.gradle')
    if (existsSync(f)) files.push(f)
  }
}

/** Brace depth, ignoring comments and string literals. */
function analyse(src) {
  let depth = 0
  let line = 1
  let inLine = false
  let inBlock = false
  let quote = null

  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    const next = src[i + 1]

    if (c === '\n') { line++; inLine = false; continue }
    if (inLine) continue
    if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++ } continue }
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue }

    if (c === '/' && next === '/') { inLine = true; i++; continue }
    if (c === '/' && next === '*') { inBlock = true; i++; continue }
    if (c === '"' || c === "'") { quote = c; continue }

    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth < 0) return { ok: false, line, reason: 'closing brace with nothing open' }
    }
  }
  if (depth !== 0) {
    return { ok: false, line, reason: `${depth > 0 ? depth + ' unclosed' : -depth + ' extra closing'} brace(s)` }
  }
  return { ok: true }
}

let failed = 0
for (const f of files) {
  if (!existsSync(f)) continue
  const rel = f.slice(ROOT.length + 1)
  const r = analyse(readFileSync(f, 'utf8'))
  if (!r.ok) {
    console.error(`  \x1b[31m✘\x1b[0m ${rel}\n      ${r.reason} (around line ${r.line})`)
    failed++
  }
}

if (failed > 0) {
  console.error(`\n  ${failed} Gradle file(s) will not parse. Fix before building.\n`)
  process.exit(1)
}
console.log('  \x1b[32m✔\x1b[0m Gradle files parse structurally')
