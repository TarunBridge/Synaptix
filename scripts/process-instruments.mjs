#!/usr/bin/env node
/**
 * Turns the supplied instrument photographs into transparent PNGs for the tray.
 *
 * Why a flood fill rather than a white threshold:
 * every one of these objects contains white *inside* it — the specular sheen
 * in the bowl, the paper on the clipboard, the highlights along the forceps.
 * A global "make white transparent" pass punches holes straight through them.
 * Filling inward from the border only removes background that is actually
 * connected to the edge, so interior white survives.
 *
 * Keeping only the largest connected component also drops the AZDENT
 * watermark floating above the tray, without hand-cropping.
 *
 *   npm run assets:instruments
 */
import sharp from 'sharp'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Originals live in the repo so the cutouts can be regenerated on any machine.
const SRC = resolve(import.meta.dirname, '..', 'assets-source')
const OUT = resolve(import.meta.dirname, '..', 'public', 'instruments')
mkdirSync(OUT, { recursive: true })

const CHROMA_MAX = 16    // near-neutral only, so pale blue glass is kept

/**
 * Per-asset white threshold. Polished steel runs almost to pure white at its
 * brightest, so a shared threshold either eats the bowl's outer rim or leaves
 * a grey halo on the matte items. Each asset gets the value that suits it.
 */
const DEFAULT_CUT = { hard: 238, soft: 216 }

/** Background flood fill from the border, then keep the largest object. */
async function cutout(file, cut = DEFAULT_CUT) {
  const WHITE_HARD = cut.hard
  const WHITE_SOFT = cut.soft
  const { data, info } = await sharp(join(SRC, file))
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true })

  const { width: w, height: h, channels: ch } = info
  const n = w * h
  const at = (i) => i * ch

  const looksBackground = (i) => {
    const p = at(i)
    if (data[p + 3] < 8) return true
    const r = data[p], g = data[p + 1], b = data[p + 2]
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    return r >= WHITE_HARD && g >= WHITE_HARD && b >= WHITE_HARD && chroma <= CHROMA_MAX
  }

  // ── 1. flood fill inward from every border pixel
  const bg = new Uint8Array(n)
  const queue = new Int32Array(n)
  let head = 0, tail = 0
  const push = (i) => { if (!bg[i] && looksBackground(i)) { bg[i] = 1; queue[tail++] = i } }

  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1) }

  while (head < tail) {
    const i = queue[head++]
    const x = i % w, y = (i / w) | 0
    if (x > 0) push(i - 1)
    if (x < w - 1) push(i + 1)
    if (y > 0) push(i - w)
    if (y < h - 1) push(i + w)
  }

  // ── 2. keep only the largest foreground component
  const label = new Int32Array(n).fill(-1)
  let best = -1, bestSize = 0, current = 0
  for (let s = 0; s < n; s++) {
    if (bg[s] || label[s] !== -1) continue
    let size = 0; head = 0; tail = 0
    label[s] = current; queue[tail++] = s
    while (head < tail) {
      const i = queue[head++]; size++
      const x = i % w, y = (i / w) | 0
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
      for (const j of nb) if (j >= 0 && !bg[j] && label[j] === -1) { label[j] = current; queue[tail++] = j }
    }
    if (size > bestSize) { bestSize = size; best = current }
    current++
  }

  // ── 3. write alpha, feathering the rim so edges are not aliased
  let minX = w, minY = h, maxX = 0, maxY = 0
  for (let i = 0; i < n; i++) {
    const p = at(i)
    let a = 255
    if (bg[i] || label[i] !== best) {
      a = 0
    } else {
      const lum = Math.max(data[p], data[p + 1], data[p + 2])
      if (lum > WHITE_SOFT) {
        const t = (lum - WHITE_SOFT) / (WHITE_HARD - WHITE_SOFT)
        a = Math.round(255 * (1 - Math.min(1, t) * 0.55))
      }
    }
    data[p + 3] = a
    if (a > 12) {
      const x = i % w, y = (i / w) | 0
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }

  const pad = 2
  const left = Math.max(0, minX - pad), top = Math.max(0, minY - pad)
  const cw = Math.min(w - left, maxX - minX + pad * 2)
  const cyh = Math.min(h - top, maxY - minY + pad * 2)

  return sharp(data, { raw: { width: w, height: h, channels: ch } })
    .extract({ left, top, width: cw, height: cyh })
}

const JOBS = [
  { file: 'clipboard.png',  out: 'clipboard.png', height: 200 },
  { file: 'scissors.jpg',   out: 'scissors.png',  height: 200 },
  { file: 'test tube.jpg',  out: 'testtube.png',  height: 200 },
  // Polished bowl: only near-pure white is background, or the fill chews
  // through the bright outer rim and flattens the left and right edges.
  { file: 'bowl.jpg',  out: 'bowl.png',  width: 320,  square: true, cut: { hard: 250, soft: 243 } },
  { file: 'tray.jpg',  out: 'tray.png',  width: 1000,               cut: { hard: 246, soft: 232 } },
]

for (const job of JOBS) {
  let img = await cutout(job.file, job.cut ?? DEFAULT_CUT)

  img = job.height
    ? img.resize({ height: job.height, fit: 'inside' })
    : img.resize({ width: job.width, fit: 'inside' })

  // A circular mask is applied in CSS, so the source must be square or the
  // bowl renders as an ellipse.
  if (job.square) {
    const buf = await img.png().toBuffer()
    const meta = await sharp(buf).metadata()
    const side = Math.max(meta.width, meta.height)
    img = sharp({
      create: { width: side, height: side, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    }).composite([{ input: buf, gravity: 'centre' }])
  }

  const info = await img.png({ compressionLevel: 9 }).toFile(join(OUT, job.out))
  console.log(`  ${job.out.padEnd(16)} ${info.width}×${info.height}  ${(info.size / 1024).toFixed(0)} KB`)
}

console.log(`\n✔ written to public/instruments/\n`)
