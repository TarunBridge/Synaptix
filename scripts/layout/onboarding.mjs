import puppeteer from 'puppeteer'

const BASE = 'http://localhost:5199/'
let FAILS = 0

const probe = () => {
  const host = document.querySelector('.viewport')
  const limit = host.getBoundingClientRect().right
  const out = []
  const walk = (el) => {
    for (const c of el.children) {
      const r = c.getBoundingClientRect()
      if (r.width > 0 && r.right > limit + 0.5) {
        out.push({ tag: c.tagName.toLowerCase(), cls: typeof c.className === 'string' ? c.className.slice(0, 50) : '',
          over: +(r.right - limit).toFixed(1), width: +r.width.toFixed(1), text: (c.textContent || '').trim().slice(0, 34) })
      }
      walk(c)
    }
  }
  walk(host)
  // Can the container actually be panned?
  const before = host.scrollLeft
  host.scrollLeft = 9999
  const panned = host.scrollLeft
  host.scrollLeft = before
  return { scrollW: host.scrollWidth, clientW: host.clientWidth, panned,
    stage: [document.querySelector('.stage').scrollWidth, document.querySelector('.stage').clientWidth],
    offenders: out.slice(0, 12) }
}

const report = async (page, name) => {
  await new Promise((r) => setTimeout(r, 350))
  const h1 = await page.evaluate(() => document.querySelector('h1')?.textContent || '(no h1)')
  name = `${name} [h1: ${h1}]`
  const res = await page.evaluate(probe)
  const bad = res.scrollW > res.clientW || res.panned > 0.5 || res.stage[0] > res.stage[1] || res.offenders.length
  if (bad) FAILS++
  console.log(`\n--- ${name}: viewport ${res.scrollW}/${res.clientW} panned=${res.panned} stage ${res.stage[0]}/${res.stage[1]}  ${bad ? '*** OVERFLOW ***' : 'ok'}`)
  for (const o of res.offenders) console.log(`      +${o.over}px <${o.tag} class="${o.cls}"> w=${o.width} "${o.text}"`)
}

const clickText = async (page, text) => {
  const ok = await page.evaluate((t) => {
    const els = [...document.querySelectorAll('button, .chip, .card--tap, label')]
    const el = els.find((e) => (e.textContent || '').trim().toLowerCase().includes(t.toLowerCase()))
    if (!el) return false
    el.click(); return true
  }, text)
  if (!ok) throw new Error(`no element containing "${text}"`)
  await new Promise((r) => setTimeout(r, 320))
}

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] })
for (const W of [320, 360, 393, 412]) {
  for (const SC of [1, 1.15, 1.3, 1.5]) {
  console.log(`\n########## width=${W} scale=${SC}`)
  const page = await browser.newPage()
  await page.setViewport({ width: W, height: 780, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await page.goto(BASE + '#/onboarding', { waitUntil: 'networkidle0' })
  await page.evaluate(async (sc) => { localStorage.clear(); const t = await import('/src/lib/theme.ts'); t.savePrefs({ ...t.loadPrefs(), scale: sc }) }, SC)
  await page.goto(BASE + '#/onboarding', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.viewport', { timeout: 30000 })
  await new Promise((r) => setTimeout(r, 600))

  await clickText(page, 'Get started')
  await report(page, 'intent')
  await clickText(page, 'Medical training')
  await clickText(page, 'Continue')
  await report(page, 'identity')

  // identity: name + dob
  await page.evaluate(() => {
    const set = (el, v) => {
      const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const ins = [...document.querySelectorAll('input')]
    const text = ins.filter((i) => i.type === 'text' || !i.type)
    if (text[0]) set(text[0], 'Tarun Naidoo')
    if (text[1]) set(text[1], 'Tarun')
    const dob = ins.find((i) => i.type === 'date')
    if (dob) set(dob, '2000-04-11')
  })
  await new Promise((r) => setTimeout(r, 300))
  await clickText(page, 'Continue')
  await report(page, 'contact')

  await page.evaluate(() => {
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    const ins = [...document.querySelectorAll('input')]
    const em = ins.find((i) => i.type === 'email') || ins[0]
    set(em, 'tarun.naidoo.student@ukzn.ac.za')
    const tel = ins.find((i) => i.type === 'tel')
    if (tel) set(tel, '+27821234567')
  })
  await new Promise((r) => setTimeout(r, 300))
  await clickText(page, 'Continue')
  await report(page, 'password')

  await page.evaluate(() => {
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    for (const i of [...document.querySelectorAll('input[type=password]')]) set(i, 'Sup3rSecret!23')
  })
  await new Promise((r) => setTimeout(r, 300))
  await clickText(page, 'Continue')
  await report(page, 'CHECK YOUR EMAIL (empty)')

  // fill the OTP from the prototype card
  await page.evaluate(() => {
    const code = document.querySelector('.card--quiet .mono.strong')?.textContent?.trim()
    const boxes = [...document.querySelectorAll('.otp-box')]
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    if (code && boxes[0]) set(boxes[0], code)
  })
  await report(page, 'CHECK YOUR EMAIL (filled)')
  await new Promise((r) => setTimeout(r, 600))

  await report(page, 'mfa')
  await clickText(page, 'Passkey')
  await clickText(page, 'Continue')
  await report(page, 'institution')

  await page.evaluate(() => {
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    const sel = document.querySelector('select')
    if (sel) { sel.selectedIndex = 1; sel.dispatchEvent(new Event('change', { bubbles: true })) }
    const ins = [...document.querySelectorAll('input')]
    if (ins[0]) set(ins[0], '221045887')
    if (ins[1]) set(ins[1], '221045887')
  })
  await new Promise((r) => setTimeout(r, 300))
  await clickText(page, 'Continue')
  await report(page, 'studentMethod')
  await clickText(page, 'Student card')
  await clickText(page, 'Continue')
  await report(page, 'UPLOAD STUDENT CARD (empty)')

  // simulate a chosen file
  const input = await page.$('input[type=file]')
  if (input) {
    await page.evaluate(() => {
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(842113)], 'student-card-front-2026-final-scan.jpg', { type: 'image/jpeg' }))
      const inp = document.querySelector('input[type=file]')
      inp.files = dt.files
      inp.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  await new Promise((r) => setTimeout(r, 500))
  await report(page, 'UPLOAD STUDENT CARD (file added)')
  await page.screenshot({ path: '/home/user/shot-upload.png' })

    await page.close()
  }
}
console.log(`\nsweep done — ${FAILS} overflow(s)`)
process.exitCode = FAILS ? 1 : 0
await browser.close()
