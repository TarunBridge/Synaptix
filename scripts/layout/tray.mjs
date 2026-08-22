import puppeteer from 'puppeteer'
const BASE = 'http://localhost:5199/'

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] })
const page = await browser.newPage()
await page.setViewport({ width: 393, height: 852, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await page.goto(BASE, { waitUntil: 'networkidle0' })
await page.evaluate(async () => {
  const app = await import('/src/lib/app.ts')
  await app.createAccount({ intent: 'PERSONAL_HEALTH', role: 'PATIENT', legalName: 'Tarun Naidoo',
    displayName: 'Tarun', email: 't@example.com', phone: '', password: 'Sup3rSecret!23',
    dateOfBirth: '2000-04-11', passkey: true, mfaMethods: ['PASSKEY'], preferredMfa: 'PASSKEY',
    emailVerified: true, phoneVerified: false, institution: '', studentNumber: '',
    registrationNumber: '', registryBody: '', verificationMethod: '', documents: [], consents: {} })
})
await page.goto(BASE + '#/app/home', { waitUntil: 'networkidle0' })
await page.waitForSelector('.tray-button', { timeout: 20000 })
await new Promise((r) => setTimeout(r, 700))

const state = () => page.evaluate(() => {
  const vis = (el) => {
    if (!el) return false
    const cs = getComputedStyle(el)
    return cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.02 && el.getBoundingClientRect().width > 0
  }
  const btn = document.querySelector('.tray-button')
  const tray = document.querySelector('.tray-container')
  const scalpel = document.querySelector('.tray-scalpel')
  return {
    button: vis(btn) && btn.dataset.hidden !== 'true',
    tray: vis(tray),
    scalpel: vis(scalpel),
    open: document.querySelector('.tray-root').dataset.open,
  }
})

const tapButton = () => page.evaluate(() => document.querySelector('.tray-button').click())
const tapScrim = () => page.evaluate(() => document.querySelector('.tray-scrim').click())

let bad = 0
const check = async (label) => {
  const s = await state()
  // The invariant: something you can act on is always on screen. Never a
  // lone scalpel with no tray and no button.
  const ok = s.button || s.tray
  if (!ok) { bad++; console.log(`  FAIL ${label}: ${JSON.stringify(s)}`) }
  return s
}

for (const delay of [0, 8, 16, 30, 60, 120, 200, 300, 419, 421, 600]) {
  // open then dismiss after `delay`ms
  await tapButton()
  await new Promise((r) => setTimeout(r, delay))
  await tapScrim()
  await new Promise((r) => setTimeout(r, 900))
  await check(`open -> scrim after ${delay}ms`)

  // close then immediately reopen within the 420ms unmount window
  await tapButton()
  await new Promise((r) => setTimeout(r, 700))
  await tapScrim()
  await new Promise((r) => setTimeout(r, delay))
  await tapButton()
  await new Promise((r) => setTimeout(r, 900))
  const s = await check(`close -> reopen after ${delay}ms`)
  if (s.open === 'true' && !s.tray) { bad++; console.log(`  FAIL invisible-open ${delay}ms: ${JSON.stringify(s)}`) }
  // reset
  await tapScrim()
  await new Promise((r) => setTimeout(r, 700))
}

// Machine-gun taps
for (let i = 0; i < 40; i++) {
  await tapButton()
  await new Promise((r) => setTimeout(r, 12))
}
await new Promise((r) => setTimeout(r, 1400))
await check('after 40 rapid taps')

console.log(bad === 0 ? '\ntray: PASS — no invisible state' : `\ntray: ${bad} FAILURE(S)`)
process.exitCode = bad ? 1 : 0
await browser.close()
