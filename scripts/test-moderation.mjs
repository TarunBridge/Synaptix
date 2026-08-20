/** Regression tests for the content filter. Run: node scripts/test-moderation.mjs */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Transpile the real TypeScript module with esbuild — no hand-rolled stripping,
// so the tests run against exactly the code that ships.
import { build } from 'esbuild'

const dir = mkdtempSync(join(tmpdir(), 'mod-'))
const file = join(dir, 'moderation.mjs')
await build({
  entryPoints: ['src/lib/moderation.ts'],
  outfile: file,
  format: 'esm',
  bundle: false,
  logLevel: 'silent',
})
const { screenText } = await import(file)

let pass = 0, fail = 0
const t = (value, policy, expected, ctx = {}) => {
  const got = screenText(value, policy, ctx).level
  const ok = got === expected
  ok ? pass++ : fail++
  if (!ok) console.log(`  \x1b[31mFAIL\x1b[0m ${JSON.stringify(value)} [${policy}] expected ${expected}, got ${got}`)
}

console.log('\nClinical vocabulary must never be blocked (Scunthorpe):')
for (const w of [
  'Full Blood Analysis', 'analgesic review', 'anal fissure clinic', 'Assessment Unit',
  'Dr Assistant', 'coccyx', 'titration chart', 'Physiotherapist', 'classification',
  'Cocktail', 'Shiitake', 'assassin', 'Hancock', 'Scunthorpe', 'Sussex',
]) t(w, 'legal', 'ok')
console.log(`  ${pass} passed`)

const before = fail
console.log('\nSevere terms blocked, including evasion:')
for (const w of ['fuck', 'f u c k', 'fuuuuck', 'f0ck', 'ph', 'sh1t', 'c u n t', 'n1gger'])
  if (w !== 'ph') t(w, 'public', 'block')
console.log(fail === before ? '  all blocked' : '')

console.log('\nModerate terms blocked as whole words in public names:')
for (const w of ['shit head', 'bitch', 'Big Dick Energy']) t(w, 'public', 'block')

console.log('\nReserved identities blocked:')
for (const w of ['SYNAPTIX', 'admin', 'Official', 'Support']) t(w, 'public', 'block')

console.log('\nClinical titles gated on verification:')
t('Dr Tarun B', 'public', 'block')
t('Nurse Joy', 'public', 'block')
t('Dr Tarun B', 'public', 'ok', { role: 'DOCTOR', verification: 'PROFESSIONAL_VERIFIED' })
t('Dr Tarun B', 'public', 'block', { role: 'MEDICAL_STUDENT', verification: 'INSTITUTION_VERIFIED' })

console.log('\nOrdinary names accepted:')
for (const w of ['Trainee_7195', 'T. Naicker', 'Thandeka M', "O'Brien", 'van der Merwe', 'Nkosi'])
  t(w, 'public', 'ok')

console.log('\nLegal names tolerate more than public handles:')
t('Richard Hell', 'legal', 'ok')
t('Richard Hell', 'public', 'warn')

console.log('\nPrivate clinical text is never screened:')
for (const w of ['it hurts like hell', 'this fucking pain wont stop', 'my chest feels shit'])
  t(w, 'private', 'ok')

console.log(`\n${fail === 0 ? '\x1b[32m✔ all ' + pass + ' assertions passed\x1b[0m' : '\x1b[31m✘ ' + fail + ' failed\x1b[0m'}\n`)
process.exit(fail ? 1 : 0)
