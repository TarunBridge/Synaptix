import puppeteer from 'puppeteer'

const BASE = 'http://localhost:5199/'

const probe = () => {
  const host = document.querySelector('.viewport')
  if (!host) return { err: 'no viewport' }
  const limit = host.getBoundingClientRect().right
  const out = []
  const walk = (el) => {
    for (const c of el.children) {
      const r = c.getBoundingClientRect()
      if (r.width > 0 && r.right > limit + 0.5) {
        out.push({ tag: c.tagName.toLowerCase(), cls: typeof c.className === 'string' ? c.className.slice(0, 46) : '',
          over: +(r.right - limit).toFixed(1), w: +r.width.toFixed(1), text: (c.textContent || '').trim().slice(0, 32) })
      }
      walk(c)
    }
  }
  walk(host)
  const before = host.scrollLeft; host.scrollLeft = 9999
  const panned = host.scrollLeft; host.scrollLeft = before
  const stage = document.querySelector('.stage')
  return { scrollW: host.scrollWidth, clientW: host.clientWidth, panned,
    stageS: stage.scrollWidth, stageC: stage.clientWidth, offenders: out.slice(0, 8) }
}

let FAILS = 0
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] })

for (const width of [320, 360, 393]) {
  for (const scale of [1, 1.3, 1.5]) {
    for (const status of ['PENDING', 'UNDER_REVIEW', 'EXPIRED', 'REJECTED', 'INFO_REQUIRED', 'INSTITUTION_VERIFIED']) {
      const page = await browser.newPage()
      await page.setViewport({ width, height: 780, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
      await page.goto(BASE, { waitUntil: 'networkidle0' })
      await page.evaluate(async (sc) => {
        const app = await import('/src/lib/app.ts')
        const theme = await import('/src/lib/theme.ts')
        theme.savePrefs({ ...theme.loadPrefs(), scale: sc })
        await app.createAccount({
          intent: 'MEDICAL_TRAINING', role: 'MEDICAL_STUDENT',
          legalName: 'Tarun Naidoo', displayName: 'Tarun',
          email: 'tarun.naidoo.student@ukzn.ac.za', phone: '+27821234567',
          password: 'Sup3rSecret!23', dateOfBirth: '2000-04-11',
          passkey: true, mfaMethods: ['PASSKEY'], preferredMfa: 'PASSKEY',
          emailVerified: true, phoneVerified: true,
          institution: 'University of KwaZulu-Natal — Nelson R Mandela School of Medicine',
          studentNumber: '221045887', registrationNumber: '',
          registryBody: 'HPCSA — Health Professions Council of South Africa',
          verificationMethod: 'STUDENT_ID',
          documents: [{ kind: 'STUDENT_ID', filename: 'student-card-front-2026-final-scan.jpg', sizeBytes: 842113, mime: 'image/jpeg' }],
          consents: {},
        })
      }, scale)
      await page.evaluate(async (st) => {
        const app = await import('/src/lib/app.ts')
        if (st === 'EXPIRED') app.expireCredential()
        else if (st !== 'PENDING') app.advanceVerification(st, 'probe')
      }, status)
      await page.goto(BASE + '#/app/profile/verification', { waitUntil: 'networkidle0' })
      await page.waitForSelector('.viewport', { timeout: 20000 })
      await new Promise((r) => setTimeout(r, 450))
      const r = await page.evaluate(probe)
      const bad = r.scrollW > r.clientW || r.panned > 0 || r.stageS > r.stageC
      if (bad) {
        FAILS++
        console.log(`w=${width} scale=${scale} ${status}: viewport ${r.scrollW}/${r.clientW} panned=${r.panned} stage ${r.stageS}/${r.stageC}  *** OVERFLOW ***`)
        for (const o of r.offenders) console.log(`      +${o.over}px <${o.tag} class="${o.cls}"> w=${o.w} "${o.text}"`)
      }
      await page.close()
    }
  }
}
console.log(`verification sweep done — ${FAILS} overflow(s)`)
process.exitCode = FAILS ? 1 : 0
await browser.close()
