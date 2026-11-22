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

/**
 * How an exercise is actually played.
 *
 * Until v2.9.0 all three shared one loop - chase a randomly placed target,
 * hold briefly, repeat - and differed only in duration and layer count. The
 * names described mechanics that did not exist: "Suture Path" had no path
 * and "Tremor Hold" relocated its target after every hit. This is the field
 * the engine now branches on.
 */
export type Mechanic = 'RESISTANCE' | 'PATH' | 'HOLD'

/**
 * Which metrics an exercise is judged on.
 *
 * Previously every exercise produced an identical five-metric breakdown
 * regardless of the skills it advertised, so the Edge Score said the same
 * thing about a 2-minute stillness drill as a 4-minute resistance drill.
 * Weights are applied in scoreRun and must sum to 1.
 */
export interface ScoreProfile {
  stability: number
  accuracy: number
  control: number
  consistency: number
}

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

/**
 * Mechanic and scoring weight per exercise.
 *
 * Kept beside EXERCISES rather than inside it so the Exercise type stays the
 * shared shape the screens already consume.
 */
export const EXERCISE_RULES: Record<string, {
  mechanic: Mechanic
  profile: ScoreProfile
  /** Headline metric, surfaced on the result screen. */
  headline: keyof ScoreProfile
}> = {
  // Sustained force against rising resistance. Judged on whether the hand
  // stays put as the load increases, not on how fast targets are found.
  'layered-resistance': {
    mechanic: 'RESISTANCE',
    profile: { stability: 0.40, accuracy: 0.15, control: 0.30, consistency: 0.15 },
    headline: 'stability',
  },
  // Tracing an ordered path at tempo. Judged on staying on the line and
  // keeping an even rhythm between nodes.
  'suture-path': {
    mechanic: 'PATH',
    profile: { stability: 0.10, accuracy: 0.45, control: 0.15, consistency: 0.30 },
    headline: 'accuracy',
  },
  // Absolute stillness against a shrinking tolerance. Judged almost entirely
  // on micro-jitter, which is the only thing the drill trains.
  'tremor-hold': {
    mechanic: 'HOLD',
    profile: { stability: 0.60, accuracy: 0.10, control: 0.05, consistency: 0.25 },
    headline: 'stability',
  },
}

export function rulesFor(exerciseId: string) {
  return EXERCISE_RULES[exerciseId] ?? EXERCISE_RULES['layered-resistance']
}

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
      // Approximate degrees, so both sources share one unit.
      this.push(((a.x ?? 0) / 9.81) * 90, ((a.y ?? 0) / 9.81) * 90)
    }
    const onOrient = (e: DeviceOrientationEvent) => {
      /*
       * Calibrated for a phone lying FLAT on an open palm.
       *
       * Dividing by 45 meant a 45-degree tilt to reach the edge of the
       * stage, which is close to vertical and not a posture a surgeon's
       * hand adopts. 18 degrees is the comfortable range of a flat palm,
       * so that now maps to the full stage.
       *
       * beta is offset by its own resting value rather than a hard-coded
       * 45, because "flat" is whatever the calibration step recorded.
       */
      // Raw tilt in degrees. Scaling to stage coordinates happens in the
      // run loop, where the difficulty-dependent gain is applied - keeping
      // it here would bake one sensitivity into every exercise.
      this.push((e.gamma ?? 0), (e.beta ?? 0))
    }
    /*
     * ONE source, not both.
     *
     * Previously devicemotion and deviceorientation were both attached and
     * both pushed into the same buffer - one in units of g (a.x / 9.81),
     * the other in tilt fractions (gamma / 45). The two disagreed on every
     * frame, so the cursor fought itself and the effective sensitivity was
     * whichever event fired last.
     *
     * Orientation is preferred: it reports absolute tilt, which is what a
     * phone resting on a flat palm actually varies. Motion is the fallback
     * for devices that do not emit orientation.
     */
    // Booleans rather than `in` guards: narrowing on `'X' in window` makes
    // TypeScript treat window as never in the else branch.
    const hasOrientation = typeof DeviceOrientationEvent !== 'undefined'
    const hasMotion = typeof DeviceMotionEvent !== 'undefined'

    if (hasOrientation) {
      window.addEventListener('deviceorientation', onOrient)
      this.detach.push(() => window.removeEventListener('deviceorientation', onOrient))
    } else if (hasMotion) {
      window.addEventListener('devicemotion', onMotion)
      this.detach.push(() => window.removeEventListener('devicemotion', onMotion))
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

/**
 * Noise, in DEGREES, at which calibration quality starts to fall and the
 * point at which it reaches zero.
 *
 * These are the numbers that broke calibration. Quality used to be
 * `1 - noise * 3`, written when SensorSource emitted normalised units
 * roughly in -1..1. v2.9.0 changed the sensor to report RAW DEGREES, with
 * the difficulty gain applied in the run loop instead - deliberately, so
 * one sensitivity was not baked into every exercise - and nothing updated
 * this formula. A hand holding a phone as still as a hand can manage
 * varies by about half a degree, which `1 - 0.5 * 3` scores as 0, so
 * calibration failed however steady the user was.
 *
 * Measured references: a phone resting on a table drifts under 0.05
 * degrees; a steady hand sits near 0.3 to 0.8; a deliberately shaky hand
 * reaches 3 to 5; waving it about exceeds 10.
 *
 * The run-loop sensitivity is untouched by this. Calibration only has to
 * decide whether the capture was usable, which is a different and much
 * more forgiving question than how hard the exercise should be.
 */
export const CALIBRATION_NOISE_CLEAN = 0.6   // degrees: full marks at or below
export const CALIBRATION_NOISE_FLOOR = 4.0   // degrees: zero at or above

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

  const steadiness = Math.max(0, Math.min(1,
    (CALIBRATION_NOISE_FLOOR - noise) / (CALIBRATION_NOISE_FLOOR - CALIBRATION_NOISE_CLEAN)))
  // The capture loop ticks every 60ms (about 17Hz) and sensor events add
  // more on top, so 12Hz is the floor for a usable sample - not 20, which
  // the tick rate alone could never reach.
  const sampling = Math.min(1, rate / 12)
  const quality = steadiness * sampling

  return { originX: ox, originY: oy, noise, microMovement: micro, sampleRateHz: rate, quality }
}

/**
 * The bar a capture has to clear.
 *
 * With the degree-based noise model above, 0.18 corresponds to roughly
 * 3.4 degrees of variation - a hand that is visibly moving, not one that
 * is merely human. A resting or steadily-held phone lands between 0.8 and
 * 1.0, so the step passes immediately, which is the point: calibration
 * records a baseline, it is not a test the user can fail at.
 */
export const CALIBRATION_MIN_QUALITY = 0.18

// ── Layered resistance ───────────────────────────────────────
/**
 * Degrees of tilt that move the cursor from centre to the edge of the stage.
 *
 * Smaller means twitchier: the same hand movement travels further, so the
 * target is harder to settle on. Expert reaches the edge in 7 degrees,
 * which makes precise placement genuinely difficult without being
 * unreachable.
 *
 * This was previously a fixed 18 degrees for every difficulty, which is why
 * even Expert felt relaxed - the tolerance shrank but the control did not
 * get any harder.
 */
export function tiltRange(difficulty: Difficulty): number {
  return { Beginner: 16, Intermediate: 12, Advanced: 9, Expert: 7 }[difficulty]
}

export interface Layer { index: number; name: string; resistance: number; targetHoldMs: number }

export function layersFor(ex: Exercise, difficulty: Difficulty): Layer[] {
  const mult = { Beginner: 0.7, Intermediate: 1.1, Advanced: 1.7, Expert: 2.4 }[difficulty]
  // Expert holds roughly two and a half times as long as Beginner.
  const holdMult = { Beginner: 0.85, Intermediate: 1.2, Advanced: 1.75, Expert: 2.4 }[difficulty]
  const names = ['Light resistance', 'Moderate resistance', 'Firm resistance', 'Dense resistance']
  return Array.from({ length: ex.layers }, (_, i) => ({
    index: i + 1,
    name: names[i] ?? `Layer ${i + 1}`,
    resistance: +(0.25 * (i + 1) * mult).toFixed(2),
    /*
     * Hold duration now scales with difficulty.
     *
     * It was a flat 2200 + 600i regardless of setting, so Expert asked for
     * exactly the same 2.2 to 4.0 seconds as Beginner and the only thing
     * that changed across the whole curve was a slightly smaller tolerance.
     * That is why Expert did not feel like Expert.
     */
    targetHoldMs: Math.round((1600 + i * 500) * holdMult),
  }))
}

// ── Per-mechanic stage geometry ──────────────────────────────

export interface PathNode { x: number; y: number }

/**
 * The incision line for Suture Path.
 *
 * A quadratic bezier sampled into ordered nodes. The trainee must reach them
 * IN SEQUENCE, which is what makes it a path rather than a scatter of
 * targets - the previous build placed targets uniformly at random, so
 * nothing was ever traced.
 *
 * Node count rises with difficulty: more nodes means less slack between
 * them and a tighter tempo.
 */
export function suturePath(difficulty: Difficulty): PathNode[] {
  const count = { Beginner: 5, Intermediate: 8, Advanced: 12, Expert: 16 }[difficulty]
  // Kept well inside the stage. The old span (0.16 to 0.84, up to y 0.10)
  // required a near-vertical phone to reach the ends.
  const a = { x: 0.28, y: 0.64 }
  const ctrl = { x: 0.50, y: 0.26 }
  const b = { x: 0.72, y: 0.64 }
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1)
    const u = 1 - t
    return {
      x: +(u * u * a.x + 2 * u * t * ctrl.x + t * t * b.x).toFixed(4),
      y: +(u * u * a.y + 2 * u * t * ctrl.y + t * t * b.y).toFixed(4),
    }
  })
}

/** Tolerance radius, in normalised stage units, for reaching a path node. */
export function pathTolerance(difficulty: Difficulty): number {
  // Steeper than before (was 0.11/0.09/0.07/0.055). Expert is now roughly
  // a third of Beginner's target rather than half.
  return { Beginner: 0.115, Intermediate: 0.085, Advanced: 0.055, Expert: 0.038 }[difficulty]
}

/**
 * Tremor Hold: the tolerance ring shrinks as the hold continues.
 *
 * `progress` is 0..1 through the current layer. Starting generous and
 * closing in is what turns a static target into an escalating stillness
 * test - the drill the name has always promised.
 */
export function holdTolerance(difficulty: Difficulty, progress: number): number {
  const start = { Beginner: 0.13, Intermediate: 0.10, Advanced: 0.072, Expert: 0.050 }[difficulty]
  // 0.70, not 0.45. Shrinking to under half the starting radius during a
  // single hold meant the tolerance often closed faster than a steady hand
  // could track, so the drill was unwinnable rather than demanding.
  const end = start * 0.70
  return +(start + (end - start) * Math.min(1, Math.max(0, progress))).toFixed(4)
}

/**
 * Layered Resistance: how far the cursor is pushed off-line by the tissue.
 *
 * A deterministic wander rather than random noise, so it can be resisted
 * with a steady hand instead of merely survived. Amplitude scales with the
 * layer's resistance value.
 */
export function resistanceOffset(resistance: number, tMs: number): { x: number; y: number } {
  const amp = resistance * 0.055
  return {
    x: +(Math.sin(tMs / 620) * amp).toFixed(4),
    y: +(Math.cos(tMs / 830) * amp * 0.7).toFixed(4),
  }
}

// ── Haptic synthesis (Screen 7) ──────────────────────────────
// Delegates to the platform layer: the Capacitor Haptics plugin in the native
// build, navigator.vibrate in a development browser (see lib/platform.ts).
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
  /**
   * Genuine failures during play: a hold broken before it completed, or a
   * path node abandoned. Previously this was only incremented when the user
   * ABANDONED the session, so hitRate was always exactly 1.0 and the
   * hitRate term in precision was a flat +30 for everybody.
   */
  misses: number
  durationMs: number
  samples: Sample[]
  layersCleared: number
  difficulty: Difficulty
  /** Selects the scoring profile. See EXERCISE_RULES. */
  exerciseId: string
  /**
   * True when the trainee stopped the drill rather than letting it finish.
   *
   * It travels with the session for two reasons: the database holds a stopped
   * run to a shorter minimum than a completed one (migration 0016), and the
   * supervisor view would otherwise read "cleared two layers" without knowing
   * whether the run ended or was ended.
   */
  endedEarly?: boolean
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

/**
 * Is the device being held, or just lying on a table?
 *
 * A hand - even a very steady one - always carries physiological tremor,
 * typically 8 to 12 Hz at small amplitude. A phone resting on a flat
 * surface has none: its sample variance collapses to sensor noise.
 *
 * Without this, the highest score in the app was available by putting the
 * phone down and waiting, which would beat every genuine attempt. Any
 * scoring system that rewards doing nothing more than doing the task well
 * is worse than no scoring at all, so a run flagged here is recorded but
 * not scored.
 *
 * Deliberately generous: the floor sits well below what any real hand
 * produces, so a genuinely exceptional trainee is never caught by it.
 */
export const UNATTENDED_VARIANCE_FLOOR = 0.00018

export function looksUnattended(samples: Sample[]): boolean {
  if (samples.length < 40) return false

  // Variance of the magnitude channel across the run.
  const mags = samples.map((s) => s.mag)
  const mean = mags.reduce((p, c) => p + c, 0) / mags.length
  const variance = mags.reduce((p, c) => p + (c - mean) ** 2, 0) / mags.length
  if (variance >= UNATTENDED_VARIANCE_FLOOR) return false

  // Corroborate with positional spread: a held phone wanders, a resting one
  // does not. Both must look inert before a run is flagged, so a trainee who
  // is merely very steady is not penalised for it.
  const xs = samples.map((s) => s.x)
  const ys = samples.map((s) => s.y)
  const spread = Math.max(
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  )
  return spread < 0.02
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

  // Attempts, not just completions. A run with no attempts at all scores 0
  // rather than the 100% the old expression implied.
  const attempts = t.hits + t.misses
  const hitRate = attempts > 0 ? t.hits / attempts : 0

  /*
   * Precision is now the exercise's OWN weighting of the four base metrics,
   * plus a completion term.
   *
   * Every exercise used to produce precision = accuracy*0.5 + stability*0.2
   * + hitRate*0.3, so a stillness drill and a path-tracing drill were judged
   * by the same formula and reported near-identical breakdowns. The weights
   * in EXERCISE_RULES make the score reflect what each drill actually
   * trains: Tremor Hold leans on stability, Suture Path on accuracy and
   * rhythm, Layered Resistance on holding against load.
   */
  const w = rulesFor(t.exerciseId).profile
  const weighted =
    stability * w.stability +
    accuracy * w.accuracy +
    control * w.control +
    consistency * w.consistency
  const precision = clamp(Math.round(weighted * 0.75 + hitRate * 100 * 0.25))

  return {
    stability, accuracy, control, consistency, precision,
    tremorHz: estimateTremorHz(t.samples),
    corrections: t.corrections,
    pathDeviation: +(dev * 10).toFixed(1),
  }
}

export function edgeBreakdown(m: TrainingMetrics, t: RunTelemetry) {
  // A run where the device was never held earns nothing. Recorded, so the
  // attempt is visible in history, but worth zero - otherwise putting the
  // phone down would outscore actually doing the exercise.
  if (looksUnattended(t.samples)) {
    return {
      rows: [{ label: 'Device was not held', value: 0 }],
      total: 0,
      unattended: true,
    }
  }

  const diffBonus = { Beginner: 1, Intermediate: 2, Advanced: 4, Expert: 6 }[t.difficulty]
  const rules = rulesFor(t.exerciseId)

  // The metric the exercise is built around is worth more, so two drills
  // played equally well no longer award the same shape of score.
  const headlineBonus: Record<string, number> = {
    stability: m.stability, accuracy: m.accuracy,
    control: m.control, consistency: m.consistency,
  }
  const rows = [
    { label: 'Stability', value: Math.round((m.stability - 70) / 3) },
    { label: 'Precision', value: Math.round((m.precision - 70) / 3) },
    { label: 'Consistency', value: Math.round((m.consistency - 70) / 4) },
    {
      label: rules.headline.charAt(0).toUpperCase() + rules.headline.slice(1) + ' focus',
      value: Math.round((headlineBonus[rules.headline] - 70) / 2.5),
    },
    // layersCleared is now earned rather than granted by the clock, so it
    // is a real performance term instead of a participation bonus.
    { label: 'Difficulty', value: diffBonus + t.layersCleared },
  ].map((r) => ({ ...r, value: Math.max(0, r.value) }))
  return { rows, total: rows.reduce((p, c) => p + c.value, 0), unattended: false }
}

// ── Leaderboard (§4.3 — pseudonymous only) ───────────────────
/*
 * DEMO ONLY.
 *
 * This invented cohort was the leaderboard until v2.12.0. The real board
 * is now ranked by the database (public.leaderboard_rpc), and these rows
 * are reached solely through useBoard()'s fallback when VITE_AUTH_MODE
 * leaves the app in demo mode. Nothing here is ever shown to a signed-in
 * trainee on the live backend.
 */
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
  /*
   * Uniqueness is NOT decided here.
   *
   * This used to compare against cohortHandles() - the invented demo
   * cohort - so a real trainee could be refused a name because it
   * clashed with a fictional one, while two real trainees could both
   * take the same name. The client can only see its own row, so the
   * check belongs where the rows are: a unique index on lower(handle)
   * with set_training_handle() turning the violation into a sentence.
   */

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
