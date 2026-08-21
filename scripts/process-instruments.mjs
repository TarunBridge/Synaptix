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
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Originals live in the repo so the cutouts can be regenerated on any machine.
const SRC = resolve(import.meta.dirname, '..', 'assets-source')
// Bundled rather than served from public/, so Vite content-hashes the
// filenames. Same-named files in public/ stay in the browser cache forever —
// a re-processed image looks unchanged until a manual hard reload.
const OUT = resolve(import.meta.dirname, '..', 'src', 'assets', 'instruments')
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

  // Pixels the source already marks transparent are background wherever they
  // are, connected to the border or not. The stethoscope's tubing encloses a
  // transparent disc; treating it as unreachable left a solid black circle.
  for (let i = 0; i < n; i++) {
    if (data[at(i) + 3] < 8) { bg[i] = 1; queue[tail++] = i }
  }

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

/**
 * Aligns an elongated instrument to the horizontal.
 *
 * The scalpel was photographed on a diagonal. Rather than guessing an angle,
 * this takes the principal axis of the opaque mask — the direction the object
 * is longest in — and rotates it flat. It then compares the mass of each half
 * and flips so the heavier end (the handle) is on the left, matching how the
 * scalpel is laid across the tray.
 */
async function alignHorizontal(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width: w, height: h, channels: ch } = info

  let n = 0, sx = 0, sy = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * ch + 3] > 24) { n++; sx += x; sy += y }
  }
  if (!n) return buf
  const cx = sx / n, cy = sy / n

  let xx = 0, yy = 0, xy = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * ch + 3] > 24) {
      const dx = x - cx, dy = y - cy
      xx += dx * dx; yy += dy * dy; xy += dx * dy
    }
  }
  const theta = 0.5 * Math.atan2(2 * xy, xx - yy)
  const deg = (theta * 180) / Math.PI

  let out = await sharp(buf)
    .rotate(-deg, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .trim({ threshold: 1 })
    .png().toBuffer()

  // Heavier half to the left.
  const r = await sharp(out).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let left = 0, right = 0
  for (let y = 0; y < r.info.height; y++) for (let x = 0; x < r.info.width; x++) {
    if (r.data[(y * r.info.width + x) * r.info.channels + 3] > 24) {
      x < r.info.width / 2 ? left++ : right++
    }
  }
  if (right > left) out = await sharp(out).flop().png().toBuffer()
  return out
}

/**
 * Recolours an instrument to brushed steel.
 *
 * The reference tray shows every tool in the same monochrome metal, which is
 * what makes them read as a matched set lying in one dish rather than a row
 * of clip-art. Luminance is kept, colour is discarded, contrast is pushed so
 * the objects sit darker than the tray floor, and a faintly cool tint stops
 * the result reading as flat grey.
 */
function silverise(pipeline) {
  return pipeline
    .greyscale()
    // Stretch first. Several sources are near-white end to end — the scalpel
    // is a white instrument shot on white — so a fixed contrast curve barely
    // moves them. Normalising gives every asset the same working range before
    // it is compressed into the steel band.
    .normalise({ lower: 1, upper: 99 })
    .linear(0.74, 34)                     // compress to roughly 34..222
    .modulate({ brightness: 0.9 })        // sit darker than the tray floor
    .tint({ r: 234, g: 239, b: 245 })     // faintly cool
}

const JOBS = [
  { file: 'clipboard.png',   out: 'clipboard.png',  height: 200, steel: true },
  { file: 'scissors.jpg',    out: 'scissors.png',   height: 200, steel: true },
  { file: 'test tube.jpg',   out: 'testtube.png',   height: 200, steel: true },
  { file: 'stethoscope.png', out: 'stethoscope.png', height: 200, steel: true },
  // Near-white instrument on white: only pure white can count as background.
  // Mirrored to handle-right / blade-left, which is how the reference lays it
  // across the tray corner. Extra punch because a white-on-white source comes
  // out flatter than the other instruments even after normalising.
  { file: 'scalpel.jpg', out: 'scalpel.png', width: 900, steel: true, align: true,
    mirror: true, punch: 1.34, cut: { hard: 250, soft: 244 } },
  // Polished bowl: only near-pure white is background, or the fill chews
  // through the bright outer rim and flattens the left and right edges.
  // Replacement arrives pre-cut with transparency, so the flood fill has
  // almost nothing to do; the coverage pass still trims any soft edge left
  // by the background removal.
  { file: 'bowl.png',  out: 'bowl.png',  width: 320,  square: true, circle: true, punch: 1.14,
    cut: { hard: 248, soft: 236 } },
  // The stock photo is lit very flat. Pushing contrast deepens the basin
  // walls and the shadow under the rim, which is what gives the tray depth.
  // Replacement supplied with the right rim intact and already cut out.
  { file: 'tray.png',  out: 'tray.png',  width: 1000, punch: 1.18,
    cut: { hard: 246, soft: 232 } },
]

const written = {}

for (const job of JOBS) {
  let img = await cutout(job.file, job.cut ?? DEFAULT_CUT)

  if (job.align) img = sharp(await alignHorizontal(await img.png().toBuffer()))
  if (job.mirror) img = img.flop()
  if (job.steel) img = silverise(img)
  if (job.punch) img = img.linear(job.punch, -(job.punch - 1) * 138)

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

  /**
   * Circular edge, found from the radial luminance profile.
   *
   * The bowl's outer rim is almost as bright as the paper it was shot on, so
   * the flood fill has to stop early and leaves a pale fringe clinging to the
   * edge. There is no clean alpha boundary to crop to — the brightness ramps
   * smoothly from rim into fringe.
   *
   * So the edge is located photometrically instead: walk inward ring by ring
   * until the mean luminance drops below the paper-bright threshold, and treat
   * that as the rim. Alpha is then ramped to zero across the last few pixels,
   * which removes the fringe without leaving a hard cookie-cutter edge.
   */
  if (job.circle) {
    const pre = await img.png().toBuffer()
    const r = await sharp(pre).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const { width: bw, height: bh, channels: bc } = r.info
    const px = r.data

    let n = 0, sx = 0, sy = 0
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      if (px[(y * bw + x) * bc + 3] > 40) { n++; sx += x; sy += y }
    }
    const cx = sx / n, cy = sy / n
    const rMax = Math.min(bw, bh) / 2

    // Mean ring luminance cannot separate the two: the rolled rim is a bright
    // highlight and averages about the same as the fringe. What does separate
    // them is *coverage* — how much of each ring is unambiguously metal. The
    // rim reads 99-100%, the fringe collapses to single digits over ~10px.
    const OBJECT_LUM = 232
    const SOLID = 0.9
    const bins = Math.ceil(rMax) + 2
    const solid = new Float64Array(bins), total = new Float64Array(bins)
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const i = (y * bw + x) * bc
      const d = Math.hypot(x - cx, y - cy)
      if (d >= rMax) continue
      const b = Math.floor(d)
      total[b]++
      const lum = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]
      if (px[i + 3] > 40 && lum < OBJECT_LUM) solid[b]++
    }

    let edge = Math.floor(rMax) - 1
    while (edge > 8 && (total[edge] === 0 || solid[edge] / total[edge] < SOLID)) edge--

    const FEATHER = 3
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const i = (y * bw + x) * bc
      const d = Math.hypot(x - cx, y - cy)
      const k = Math.max(0, Math.min(1, (edge - d) / FEATHER))
      px[i + 3] = Math.round(px[i + 3] * k)
    }

    const left = Math.max(0, Math.round(cx - edge))
    const top = Math.max(0, Math.round(cy - edge))
    img = sharp(px, { raw: { width: bw, height: bh, channels: bc } }).extract({
      left, top,
      width: Math.min(bw - left, Math.round(edge * 2)),
      height: Math.min(bh - top, Math.round(edge * 2)),
    })
    console.log(`    disc edge at r=${edge} (${(SOLID * 100).toFixed(0)}% coverage), fringe trimmed`)
  }

  const buf = await img.png({ compressionLevel: 9 }).toBuffer()
  const meta = await sharp(buf).metadata()

  // Content hash in the filename. Dev serves source assets from stable URLs
  // and only the production build fingerprints them, so re-processing an
  // image otherwise leaves the browser on its cached copy — the change is
  // written to disk and never fetched. Hashing here makes that impossible in
  // every environment.
  const base = job.out.replace(/\.png$/, '')
  const hash = createHash('md5').update(buf).digest('hex').slice(0, 8)
  const name = `${base}.${hash}.png`

  for (const existing of readdirSync(OUT)) {
    if (existing.startsWith(`${base}.`) && existing.endsWith('.png') && existing !== name) {
      unlinkSync(join(OUT, existing))
    }
  }

  writeFileSync(join(OUT, name), buf)
  written[base] = name
  console.log(`  ${name.padEnd(28)} ${meta.width}×${meta.height}  ${(buf.length / 1024).toFixed(0)} KB`)
}

// Barrel so nothing else has to know the hashes.
const order = ['tray', 'bowl', 'clipboard', 'scissors', 'testtube', 'stethoscope', 'scalpel']
const lines = [
  '// GENERATED by scripts/process-instruments.mjs — do not edit.',
  '// Filenames carry a content hash so a re-processed image can never be',
  '// served from cache. Run: npm run assets:instruments',
  '',
  ...order.filter((k) => written[k]).map((k) => `import ${k} from './${written[k]}'`),
  '',
  `export { ${order.filter((k) => written[k]).join(', ')} }`,
  '',
]
writeFileSync(join(OUT, 'index.ts'), lines.join('\n'))

console.log(`\n✔ written to src/assets/instruments/\n`)
