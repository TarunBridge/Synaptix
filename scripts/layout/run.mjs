/**
 * Layout regression suite.
 *
 * These checks exist because three separate screens were reported as
 * "scrolling sideways", and reasoning about the CSS was not enough to find
 * the cause — the culprit was a `1fr` grid track whose automatic minimum is
 * the item's min-content width, so one `white-space: nowrap` filename set a
 * floor under the entire phone shell. The suite measures real layout in a
 * real engine instead.
 *
 * Usage:
 *
 *     npm i -D puppeteer                       # ~150 MB, not installed by default
 *     npm run dev -- --port 5199 --strictPort  # in another terminal
 *     npm run test:layout
 *
 * Puppeteer is deliberately NOT a dependency in package.json: it downloads a
 * Chromium build, and nobody wants that on the critical path of an Android
 * build. Install it only when you want to run these.
 */
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

try {
  require.resolve('puppeteer')
} catch {
  console.error('\n  puppeteer is not installed.\n')
  console.error('    npm i -D puppeteer\n')
  console.error('  Then start the dev server on port 5199 and run this again.\n')
  console.error('  It is intentionally NOT a saved dependency: it downloads a')
  console.error('  ~300 MB headless Chrome, which everyone cloning the repo would')
  console.error('  otherwise pull on npm install for a suite they may never run.\n')
  process.exit(1)
}

const BASE = process.env.SYNAPTIX_BASE ?? 'http://localhost:5199/'
try {
  const res = await fetch(BASE, { signal: AbortSignal.timeout(4000) })
  if (!res.ok) throw new Error(String(res.status))
} catch {
  console.error(`\n  No dev server answering at ${BASE}\n`)
  console.error('    npm run dev -- --port 5199 --strictPort\n')
  process.exit(1)
}

const suites = process.argv.slice(2)
const all = ['routes', 'onboarding', 'verification', 'tray']
const run = suites.length ? suites : all

let failed = false
for (const name of run) {
  console.log(`\n══ ${name} ${'═'.repeat(Math.max(0, 60 - name.length))}`)
  const code = await new Promise((resolve) => {
    spawn(process.execPath, [join(here, `${name}.mjs`)], { stdio: 'inherit' })
      .on('close', resolve)
  })
  if (code !== 0) failed = true
}
process.exit(failed ? 1 : 0)
