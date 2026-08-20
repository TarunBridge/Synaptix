// ─────────────────────────────────────────────────────────────
// Surgeon's Edge — training engine (Flow A)
// Sensor capture, calibration, layered resistance, scoring.
//
// The web build uses DeviceMotion/DeviceOrientation where available
// and falls back to pointer/mouse tracking so the flow is fully
// exercisable on desktop. A native build would swap `SensorSource`
// for CoreMotion / Android SensorManager without touching the rest.
// ─────────────────────────────────────────────────────────────

import type { Exercise, LeaderboardRow, TrainingMetrics } from './types'
import { capabilities, hapticEngine, isNative, requestMotionAccess } from './platform'
import { screenText, type ScreenContext } from './moderation'

export const EXERCISES: Exercise[] = [
  {
    exerciseId: 'layered-resistance',
    name: 'Layered Resistance',
    blurb: 'Train precision through progressively increasing resistance.',
    minutes: 4,
    skills: ['Stability', 'Precision', 'Controlled movement'],
    levels: 4,
    layers: 4,
  },
  {
    exerciseId: 'suture-path',
    name: 'Suture Path',
    blurb: 'Follow a curved path with consistent tempo and minimal correction.',
    minutes: 3,
    skills: ['Path accuracy', 'Tempo', 'Wrist control'],
    levels: 4,
    layers: 3,
  },
  {
    exerciseId: 'tremor-hold',
    name: 'Tremor Hold',
    blurb: 'Sustain a fixed position while micro-movement is measured.',
    minutes: 2,
    skills: ['Micro-stability', 'Endurance'],
    levels: 3,
    layers: 2,
  },
]

export const DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced', 'Expert'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]

// ── Sensor availability (Screen 3) ───────────────────────────
export interface SensorStatus {
  gyroscope: 'READY' | 'UNAVAILABLE' | 'PERMISSION'
  accelerometer: 'READY' | 'UNAVAILABLE' | 'PERMISSION'
  haptics: 'READY' | 'UNAVAILABLE'
  fallback: boolean
}

export async function probeSensors(): Promise<SensorStatus> {
  const caps = capabilities()
  const hasMotion = caps.motion
  const hasOrient = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window

  // Native grants sensors outright; the web may need an explicit user gesture.
  const granted = isNative() ? true : await requestMotionAccess()

  return {
    gyroscope: hasOrient && granted ? 'READY' : granted ? 'UNAVAILABLE' : 'PERMISSION',
    accelerometer: hasMotion && granted ? 'READY' : granted ? 'UNAVAILABLE' : 'PERMISSION',
    haptics: caps.haptics ? 'READY' : 'UNAVAILABLE',
    fallback: !(hasMotion && granted),
  }
}

// ── Unified sensor source ────────────────────────────────────
export interface Sample { t: number; x: number; y: number; mag: number }

export class SensorSource {
  private samples: Sample[] = []
  private detach: (() => void)[] = []
  private lastX = 0
  private lastY = 0

  start(el?: HTMLElement | null) {
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity
      if (!a) return
      this.push((a.x ?? 0) / 9.81, (a.y ?? 0) / 9.81)
    }
    const onOrient = (e: DeviceOrientationEvent) => {
      this.push(((e.gamma ?? 0) / 45), ((e.beta ?? 0) - 45) / 45)
    }
    if ('DeviceMotionEvent' in window) {
      window.addEventListener('devicemotion', onMotion)
      this.detach.push(() => window.removeEventListener('devicemotion', onMotion))
    }
    if ('DeviceOrientationEvent' in window) {
      window.addEventListener('deviceorientation', onOrient)
      this.detach.push(() => window.removeEventListener('deviceorientation', onOrient))
    }
    // Pointer fallback so desktop reviewers can complete the flow.
    const target = el ?? window
    const onPointer = (ev: Event) => {
      const e = ev as PointerEvent
      const r = el?.getBoundingClientRect()
      const cx = r ? r.left + r.width / 2 : window.innerWidth / 2
      const cy = r ? r.top + r.height / 2 : window.innerHeight / 2
      const half = r ? r.width / 2 : 200
      this.push((e.clientX - cx) / half, (e.clientY - cy) / half)
    }
    target.addEventListener('pointermove', onPointer as EventListener)
    this.detach.push(() => target.removeEventListener('pointermove', onPointer as EventListener))
  }

  private push(x: number, y: number) {
    const t = performance.now()
    const dx = x - this.lastX
    const dy = y - this.lastY
    this.lastX = x
    this.lastY = y
    this.samples.push({ t, x, y, mag: Math.hypot(dx, dy) })
    if (this.samples.length > 4000) this.samples.shift()
  }

  /** Synthesises drift when no real input arrives, so a session always yields data. */
  tick() {
    if (!this.samples.length || performance.now() - this.samples[this.samples.length - 1].t > 120) {
      const drift = (Math.random() - 0.5) * 0.05
      this.push(this.lastX + drift, this.lastY + drift * 0.7)
    }
  }

  read(): Sample[] { return this.samples }
  latest(): Sample | undefined { return this.samples[this.samples.length - 1] }
  clear() { this.samples = [] }
  stop() { this.detach.forEach((f) => f()); this.detach = [] }
}

// ── Calibration (Screen 4) ───────────────────────────────────
export interface Baseline {
  originX: number
  originY: number
  noise: number
  microMovement: number
  sampleRateHz: number
  quality: number // 0..1
}

export function computeBaseline(samples: Sample[], windowMs: number): Baseline | null {
  if (samples.length < 8) return null
  const xs = samples.map((s) => s.x)
  const ys = samples.map((s) => s.y)
  const mean = (a: number[]) => a.reduce((p, c) => p + c, 0) / a.length
  const ox = mean(xs)
  const oy = mean(ys)
  const sd = (a: number[], m: number) => Math.sqrt(mean(a.map((v) => (v - m) ** 2)))
  const noise = (sd(xs, ox) + sd(ys, oy)) / 2
  const micro = mean(samples.map((s) => s.mag))
  const rate = (samples.length / windowMs) * 1000
  const quality = Math.max(0, Math.min(1, 1 - noise * 3)) * Math.min(1, rate / 20)
  return { originX: ox, originY: oy, noise, microMovement: micro, sampleRateHz: rate, quality }
}

export const CALIBRATION_MIN_QUALITY = 0.18

// ── Layered resistance ───────────────────────────────────────
export interface Layer { index: number; name: string; resistance: number; targetHoldMs: number }

export function layersFor(ex: Exercise, difficulty: Difficulty): Layer[] {
  const mult = { Beginner: 0.7, Intermediate: 1, Advanced: 1.35, Expert: 1.7 }[difficulty]
  const names = ['Light resistance', 'Moderate resistance', 'Firm resistance', 'Dense resistance']
  return Array.from({ length: ex.layers }, (_, i) => ({
    index: i + 1,
    name: names[i] ?? `Layer ${i + 1}`,
    resistance: +(0.25 * (i + 1) * mult).toFixed(2),
    targetHoldMs: Math.round(2200 + i * 600),
  }))
}

// ── Haptic synthesis (Screen 7) ──────────────────────────────
// Delegates to the platform layer: Taptic Engine on native iOS, the vibration
// motor on Android, and nothing at all in an iOS browser (see lib/platform.ts).
export const haptics = {
  enabled: true,
  continuous(resistance: number) { if (this.enabled) hapticEngine.resistance(resistance) },
  layerChange(index: number) { if (this.enabled) hapticEngine.layer(index) },
  /** The unmistakable POP on a successful target interaction. */
  pop() { if (this.enabled) hapticEngine.pop() },
  complete() { if (this.enabled) hapticEngine.complete() },
}

// ── Scoring (Screens 8–9) ────────────────────────────────────
export interface RunTelemetry {
  deviations: number[]
  corrections: number
  hits: number
  misses: number
  durationMs: number
  samples: Sample[]
  layersCleared: number
  difficulty: Difficulty
}

function clamp(n: number, lo = 0, hi = 100) { return Math.max(lo, Math.min(hi, n)) }

/** Dominant tremor frequency via a coarse zero-crossing estimate. */
export function estimateTremorHz(samples: Sample[]): number {
  if (samples.length < 16) return 0
  const xs = samples.map((s) => s.x)
  const m = xs.reduce((p, c) => p + c, 0) / xs.length
  let crossings = 0
  for (let i = 1; i < xs.length; i++) {
    if ((xs[i - 1] - m) * (xs[i] - m) < 0) crossings++
  }
  const seconds = (samples[samples.length - 1].t - samples[0].t) / 1000
  return seconds > 0 ? +(crossings / 2 / seconds).toFixed(1) : 0
}

export function scoreRun(t: RunTelemetry): TrainingMetrics {
  const dev = t.deviations.length
    ? t.deviations.reduce((p, c) => p + c, 0) / t.deviations.length
    : 0.5
  const devSd = t.deviations.length
    ? Math.sqrt(t.deviations.reduce((p, c) => p + (c - dev) ** 2, 0) / t.deviations.length)
    : 0.3
  const jitter = t.samples.length
    ? t.samples.reduce((p, c) => p + c.mag, 0) / t.samples.length
    : 0.2

  const stability = clamp(Math.round(100 - jitter * 260))
  const accuracy = clamp(Math.round(100 - dev * 130))
  const consistency = clamp(Math.round(100 - devSd * 190))
  const correctionRate = t.durationMs > 0 ? t.corrections / (t.durationMs / 1000) : 0
  const control = clamp(Math.round(100 - correctionRate * 22))
  const hitRate = t.hits + t.misses > 0 ? t.hits / (t.hits + t.misses) : 0
  const precision = clamp(Math.round(accuracy * 0.5 + stability * 0.2 + hitRate * 100 * 0.3))

  return {
    stability, accuracy, control, consistency, precision,
    tremorHz: estimateTremorHz(t.samples),
    corrections: t.corrections,
    pathDeviation: +(dev * 10).toFixed(1),
  }
}

export function edgeBreakdown(m: TrainingMetrics, t: RunTelemetry) {
  const diffBonus = { Beginner: 1, Intermediate: 2, Advanced: 4, Expert: 6 }[t.difficulty]
  const rows = [
    { label: 'Stability', value: Math.round((m.stability - 70) / 3) },
    { label: 'Precision', value: Math.round((m.precision - 70) / 3) },
    { label: 'Consistency', value: Math.round((m.consistency - 70) / 4) },
    { label: 'Difficulty', value: diffBonus + t.layersCleared },
  ].map((r) => ({ ...r, value: Math.max(0, r.value) }))
  return { rows, total: rows.reduce((p, c) => p + c.value, 0) }
}

// ── Leaderboard (§4.3 — pseudonymous only) ───────────────────
const COHORT: { handle: string; edgeScore: number }[] = [
  { handle: 'Trainee_4410', edgeScore: 902 },
  { handle: 'Trainee_9127', edgeScore: 884 },
  { handle: 'R. Mokoena', edgeScore: 873 },
  { handle: 'Trainee_2288', edgeScore: 869 },
  { handle: 'J. Naidoo', edgeScore: 861 },
  { handle: 'Trainee_7031', edgeScore: 855 },
  { handle: 'Trainee_5590', edgeScore: 832 },
  { handle: 'S. Dlamini', edgeScore: 818 },
  { handle: 'Trainee_1204', edgeScore: 806 },
  { handle: 'Trainee_6663', edgeScore: 791 },
]

/** Names already in use in the cohort — a collision would break "isYou" matching. */
export function cohortHandles(): string[] {
  return COHORT.map((c) => c.handle)
}

/** Fresh pseudonymous handle, from a CSPRNG. Never derived from the legal name. */
export function generateHandle(): string {
  const a = new Uint16Array(1)
  crypto.getRandomValues(a)
  return `Trainee_${(a[0] % 9000) + 1000}`
}

export const HANDLE_MIN = 3
export const HANDLE_MAX = 24

/**
 * Display names are published to the cohort leaderboard, so this is the last
 * gate before a user can put something identifying on a public board. It
 * blocks the two shapes people paste by accident — contact details — and
 * rejects collisions with an existing cohort entry.
 */
export function validateHandle(
  raw: string,
  ctx: ScreenContext = {},
): string | null {
  const v = raw.trim()
  if (v.length < HANDLE_MIN) return `At least ${HANDLE_MIN} characters.`
  if (v.length > HANDLE_MAX) return `No more than ${HANDLE_MAX} characters.`
  if (!/^[\p{L}\p{N} .'_-]+$/u.test(v)) return 'Letters, numbers, spaces, and . _ - only.'
  if (/\s{2,}/.test(v)) return 'Only single spaces.'
  if (/@/.test(v) || /\.(com|org|net|za|ac)\b/i.test(v)) return 'This looks like an email address.'
  if (/\d[\d\s-]{7,}/.test(v)) return 'This looks like a phone number.'
  if (cohortHandles().some((h) => h.toLowerCase() === v.toLowerCase()))
    return 'Someone in your cohort already uses that name.'

  const screened = screenText(v, 'public', ctx)
  if (screened.level === 'block') return screened.reason ?? 'Please choose different wording.'

  return null
}

/** Non-blocking advisories, shown beneath the field. */
export function advisoryForHandle(raw: string, ctx: ScreenContext = {}): string | null {
  const r = screenText(raw, 'public', ctx)
  return r.level === 'warn' ? r.reason ?? null : null
}

export function leaderboard(you: { handle: string; edgeScore: number }): LeaderboardRow[] {
  const all = [...COHORT, { handle: you.handle, edgeScore: you.edgeScore }]
    .sort((a, b) => b.edgeScore - a.edgeScore)
  return all.map((r, i) => ({
    rank: i + 1,
    handle: r.handle,
    edgeScore: r.edgeScore,
    isYou: r.handle === you.handle,
  }))
}

export function rankOf(rows: LeaderboardRow[]): number {
  return rows.find((r) => r.isYou)?.rank ?? rows.length
}

// ── Daily challenge ──────────────────────────────────────────
export function dailyChallengeRemainingMs(): number {
  const now = new Date()
  const end = new Date(now)
  end.setHours(23, 59, 59, 999)
  return end.getTime() - now.getTime()
}
