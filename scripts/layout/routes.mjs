import puppeteer from 'puppeteer'
const BASE = 'http://localhost:5199/'

const ROUTES = [
  '/app/home', '/app/tests', '/app/tests/labs', '/app/tests/breathing', '/app/tests/trends',
  '/app/tests/analyses', '/app/tests/monitoring', '/app/tests/learn',
  '/app/train', '/app/train/scores', '/app/train/leaderboard', '/app/train/breathing',
  '/app/profile', '/app/profile/account', '/app/profile/experience', '/app/profile/verification',
  '/app/profile/security', '/app/profile/devices', '/app/profile/notifications',
  '/app/profile/audit', '/app/profile/data', '/app/profile/domains', '/app/profile/consents',
  '/app/profile/accessibility',
]

const probe = () => {
  const host = document.querySelector('.viewport')
  if (!host) return null
  const limit = host.getBoundingClientRect().right
  const out = []
  const walk = (el) => {
    for (const c of el.children) {
      const r = c.getBoundingClientRect()
      if (r.width > 0 && r.right > limit + 0.5) {
        out.push({ tag: c.tagName.toLowerCase(), cls: typeof c.className === 'string' ? c.className.slice(0, 44) : '',
          over: +(r.right - limit).toFixed(1), w: +r.width.toFixed(1), text: (c.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) })
      }
      walk(c)
    }
  }
  walk(host)
  const before = host.scrollLeft; host.scrollLeft = 9999
  const panned = host.scrollLeft; host.scrollLeft = before
  const stage = document.querySelector('.stage')
  return { sw: host.scrollWidth, cw: host.clientWidth, panned, ss: stage.scrollWidth, sc: stage.clientWidth, out: out.slice(0, 6) }
}

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] })
let fails = 0
for (const W of [320, 360, 412]) {
  for (const SC of [1, 1.5]) {
    const page = await browser.newPage()
    await page.setViewport({ width: W, height: 780, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await page.goto(BASE, { waitUntil: 'networkidle0' })
    await page.evaluate(async (sc) => {
      const app = await import('/src/lib/app.ts')
      const t = await import('/src/lib/theme.ts')
      t.savePrefs({ ...t.loadPrefs(), scale: sc })
      await app.createAccount({ intent: 'MEDICAL_TRAINING', role: 'MEDICAL_STUDENT',
        legalName: 'Tarun Naidoo', displayName: 'Tarun', email: 'tarun.naidoo.student@ukzn.ac.za',
        phone: '+27821234567', password: 'Sup3rSecret!23', dateOfBirth: '2000-04-11',
        passkey: true, mfaMethods: ['PASSKEY', 'AUTHENTICATOR', 'EMAIL_OTP', 'SMS_OTP'], preferredMfa: 'PASSKEY',
        emailVerified: true, phoneVerified: true,
        institution: 'University of KwaZulu-Natal — Nelson R Mandela School of Medicine',
        studentNumber: '221045887', registrationNumber: '',
        registryBody: 'HPCSA — Health Professions Council of South Africa', verificationMethod: 'STUDENT_ID',
        documents: [{ kind: 'STUDENT_ID', filename: 'student-card-front-2026-final-scan.jpg', sizeBytes: 842113, mime: 'image/jpeg' }],
        consents: {} })
    }, SC)
    for (const route of ROUTES) {
      await page.goto(BASE + '#' + route, { waitUntil: 'networkidle0' })
      try { await page.waitForSelector('.viewport', { timeout: 8000 }) } catch { continue }
      await new Promise((r) => setTimeout(r, 320))
      const r = await page.evaluate(probe)
      if (!r) continue
      if (r.sw > r.cw || r.panned > 0.5 || r.ss > r.sc) {
        fails++
        console.log(`w=${W} scale=${SC} ${route}: viewport ${r.sw}/${r.cw} panned=${r.panned.toFixed(1)} stage ${r.ss}/${r.sc}`)
        for (const o of r.out) console.log(`      +${o.over}px <${o.tag} class="${o.cls}"> w=${o.w} "${o.text}"`)
      }
    }
    await page.close()
  }
}
console.log(`\nroute sweep done — ${fails} overflow(s)`)
process.exitCode = fails ? 1 : 0
await browser.close()
