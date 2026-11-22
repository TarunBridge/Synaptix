import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Card, Icon, Metric, timeAgo } from '../components/ui'
import { NavBar } from '../components/shell'
import { useApp } from '../lib/app'
import { audit, store } from '../lib/store'
import { useRealBackend } from '../lib/auth/provider'
import { ensureTrainingIdentity, submitSession } from '../lib/auth/trainingBoard'
import { professionalFeaturesUnlocked } from '../lib/rbac'
import { useBoard } from '../lib/useBoard'
import {
  CALIBRATION_MIN_QUALITY, DIFFICULTIES, EXERCISES, SensorSource, computeBaseline,
  edgeBreakdown, haptics, holdTolerance, layersFor, looksUnattended,
  pathTolerance,
  probeSensors, resistanceOffset, rulesFor, scoreRun, suturePath, tiltRange,
  type Baseline, type Difficulty, type RunTelemetry, type SensorStatus,
} from '../lib/training'
import { capabilities, preloadHaptics } from '../lib/platform'
import type { Exercise, TrainingMetrics, TrainingSession } from '../lib/types'
import { coachNoteFor } from '../lib/coach'
import { VerificationBanner } from './MedicalHome'

// ═════════════ Screen 1 — Surgeon's Edge landing ═════════════
export default function Train() {
  const nav = useNavigate()
  const s = useApp()
  const ti = s.training.identity
  const unlocked = professionalFeaturesUnlocked(s.identity?.verificationStatus)
  const best = Math.max(0, ...s.training.sessions.map((x) => x.metrics.precision))

  return (
    <div className="screen stack gap-14">
      <div style={{ paddingTop: 10 }}>
        <h1>Train</h1>
        <p className="dim small mt-4">Surgeon&rsquo;s Edge · performance · breathing.</p>
      </div>

      {!unlocked && <VerificationBanner status={s.identity?.verificationStatus} />}

      <Card className="card--accent">
        <div className="row between">
          <div>
            <div className="eyebrow">Edge Score</div>
            <div className="midnum mt-8">{ti?.edgeScore ?? 0}</div>
          </div>
          <div className="stack gap-14" style={{ textAlign: 'right' }}>
            <div><div className="eyebrow">Previous best</div><div className="mono strong mt-4">{ti?.personalBest ?? best}%</div></div>
            <div><div className="eyebrow">Streak</div><div className="mono strong mt-4">{ti?.streakDays ?? 0} days</div></div>
          </div>
        </div>
      </Card>

      <Card>
        <div className="eyebrow" style={{ marginBottom: 10 }}>Current level</div>
        <div className="row between">
          <div className="strong">Level {s.training.sessions[0]?.level ?? 1}</div>
          <span className="badge badge--accent">Intermediate</span>
        </div>
      </Card>

      <Button size="wide" onClick={() => nav('/app/train/edge')}>Start training</Button>

      {/* Scores and Breathing now live inside Train rather than in the tab bar. */}
      <Card style={{ padding: '2px 16px' }}>
        <button className="listrow" onClick={() => nav('/app/train/scores')}>
          <span className="listrow__icon"><Icon.scores width={17} height={17} /></span>
          <span className="grow stack gap-2">
            <span className="small strong">Scores</span>
            <span className="tiny faint">
              Edge Score {ti?.edgeScore ?? 0} · best {ti?.personalBest ?? best}% · {ti?.streakDays ?? 0}-day streak
            </span>
          </span>
          <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)' }} />
        </button>
        <button className="listrow" onClick={() => nav('/app/train/leaderboard')}>
          <span className="listrow__icon"><Icon.trophy width={17} height={17} /></span>
          <span className="grow stack gap-2">
            <span className="small strong">Leaderboard</span>
            <span className="tiny faint">{unlocked ? 'Cohort ranking' : 'Locked until verified'}</span>
          </span>
          <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)' }} />
        </button>
        <button className="listrow" onClick={() => nav('/app/train/breathing')}>
          <span className="listrow__icon"><Icon.lung width={17} height={17} /></span>
          <span className="grow stack gap-2">
            <span className="small strong">Breathing</span>
            <span className="tiny faint">
              {s.health.breathing.length} recordings · last {s.health.breathing[0] ? timeAgo(s.health.breathing[0].recordedAt) : '—'}
            </span>
          </span>
          <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)' }} />
        </button>
      </Card>

      <div className="eyebrow mt-8">Available exercises</div>
      {EXERCISES.map((e) => (
        <Card key={e.exerciseId} className="exercise-card"
          onClick={() => nav(`/app/train/edge?ex=${e.exerciseId}`)}>
          <div className="row between" style={{ gap: 12 }}>
            <div className="row gap-12" style={{ minWidth: 0 }}>
              <span className="exercise-card__icon"><Icon.train width={18} height={18} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="strong" style={{ fontSize: 15.5 }}>{e.name}</div>
                <div className="tiny faint mt-4">{e.minutes} min · {e.layers} layers</div>
              </div>
            </div>
            <Icon.chev width={16} height={16} style={{ color: 'var(--accent)', flex: 'none' }} />
          </div>
          <p className="tiny faint mt-12">{e.blurb}</p>
          {/* The skills each drill trains. They differ per exercise now, so
              showing them makes the three visibly distinct in the list
              rather than three identically-styled paragraphs. */}
          <div className="row gap-6 wrap mt-12">
            {e.skills.map((k) => (
              <span key={k} className="exercise-card__skill">{k}</span>
            ))}
          </div>
        </Card>
      ))}

      <div className="eyebrow mt-8">Training history</div>
      <Card style={{ padding: '2px 16px' }}>
        {s.training.sessions.slice(0, 5).map((t) => {
          const ex = EXERCISES.find((e) => e.exerciseId === t.exerciseId)
          return (
            <div className="listrow listrow--static" key={t.sessionId}>
              <span className="listrow__icon" style={{ width: 30, height: 30, borderRadius: 9 }}><Icon.train width={14} height={14} /></span>
              <span className="grow stack gap-2">
                <span className="small">{ex?.name ?? t.exerciseId}</span>
                <span className="tiny faint">{timeAgo(t.startedAt)} · Level {t.level}</span>
              </span>
              <span className="mono small" style={{ color: 'var(--good)' }}>+{t.edgeDelta}</span>
            </div>
          )
        })}
      </Card>

      <div style={{ height: 8 }} />
    </div>
  )
}

// ═════════════ The full session flow, Screens 2–10 ═══════════
type Stage = 'select' | 'sensors' | 'calibrate' | 'brief' | 'active' | 'complete' | 'edge' | 'board'

export function EdgeSession() {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const s = useApp()
  const real = useRealBackend()

  const initialEx = EXERCISES.find((e) => e.exerciseId === params.get('ex')) ?? EXERCISES[0]
  const [exercise, setExercise] = useState<Exercise>(initialEx)
  const [difficulty, setDifficulty] = useState<Difficulty>('Intermediate')
  const [stage, setStage] = useState<Stage>('select')
  const [sensors, setSensors] = useState<SensorStatus | null>(null)
  const [baseline, setBaseline] = useState<Baseline | null>(null)
  const [telemetry, setTelemetry] = useState<RunTelemetry | null>(null)
  const [metrics, setMetrics] = useState<TrainingMetrics | null>(null)
  const [saved, setSaved] = useState<TrainingSession | null>(null)
  /*
   * Why the server did not score this run, when it did not.
   *
   * The submit is deliberately fire-and-forget: the run is already saved on the
   * device and the completion screen is already up, and a trainee on a bad
   * connection should not be shown a sync error for a drill they finished. But
   * "deliberately silent" and "invisible" are not the same thing. A refusal -
   * a run too short, the hourly ceiling - used to disappear entirely, which is
   * why "I stopped the drill and nothing was recorded" took a database read to
   * diagnose. It is now stated, in one line, under the score.
   */
  const [syncNote, setSyncNote] = useState('')

  const source = useMemo(() => new SensorSource(), [])
  useEffect(() => () => source.stop(), [source])

  const finish = (t: RunTelemetry) => {
    const m = scoreRun(t)
    const bd = edgeBreakdown(m, t)
    const session: TrainingSession = {
      sessionId: crypto.randomUUID(),
      trainingUserId: s.training.identity?.trainingUserId ?? 'tu-1',
      exerciseId: exercise.exerciseId,
      startedAt: Date.now() - t.durationMs,
      completedAt: Date.now(),
      level: (s.training.sessions[0]?.level ?? 1),
      difficulty,
      layersCleared: t.layersCleared,
      metrics: m,
      edgeDelta: bd.total,
      breakdown: bd.rows,
    }
    store.set((st) => ({
      ...st,
      training: {
        identity: st.training.identity
          ? {
              ...st.training.identity,
              edgeScore: st.training.identity.edgeScore + bd.total,
              personalBest: Math.max(st.training.identity.personalBest, m.precision),
            }
          : null,
        sessions: [session, ...st.training.sessions],
      },
    }))
    audit('TRAINING_SESSION_COMPLETED', 'SUCCESS', `${exercise.exerciseId} +${bd.total}`)
    haptics.complete()
    setSyncNote('')
    setTelemetry(t); setMetrics(m); setSaved(session); setStage('complete')

    /*
     * Send it to the server, and take the server's Edge Score back.
     *
     * Runs only lived in localStorage before this, so a reinstall erased
     * every session and the leaderboard was a hard-coded array. The score
     * returned here is the one the database derived - the rolling mean of
     * the last ten runs, clamped - so the number on the board and the
     * number in Scores cannot drift apart.
     *
     * Deliberately not awaited and deliberately silent: the run is already
     * saved on the device, the completion screen is already up, and a
     * trainee on a bad connection should not be shown a sync error for a
     * drill they finished correctly. The next completed run retries.
     */
    if (real) {
      void (async () => {
        try {
          await ensureTrainingIdentity(s.professional?.institution ?? null)
          const serverScore = await submitSession(session.startedAt, {
            score: Math.max(0, Math.min(1000, Math.round(m.precision))),
            exercise: exercise.exerciseId,
            difficulty,
            durationMs: t.durationMs,
            layersCleared: t.layersCleared,
            metrics: m,
          })
          store.set((st) => ({
            ...st,
            training: {
              ...st.training,
              identity: st.training.identity
                ? { ...st.training.identity, edgeScore: serverScore }
                : st.training.identity,
            },
          }))
        } catch (e) {
          /* Offline or refused: the local record stands, and the reason is shown
           * rather than swallowed. */
          const msg = e instanceof Error ? e.message : String(e)
          setSyncNote(
            /three seconds/i.test(msg)
              ? 'That run was too short to score. It is saved on this phone only.'
              : /too short/i.test(msg)
                ? 'A run this short is saved on this phone, not scored on the server.'
                : `Saved on this phone. The server did not score it: ${msg}`,
          )
        }
      })()
    }
  }

  return (
    <div className="screen">
      {stage !== 'active' && <NavBar title={exercise.name} onBack={() => nav('/app/train')} />}

      {stage === 'select' && (
        <ExerciseSelect exercise={exercise} setExercise={setExercise} difficulty={difficulty}
          setDifficulty={setDifficulty} onNext={() => setStage('sensors')} />
      )}
      {stage === 'sensors' && (
        <SensorPrep status={sensors} setStatus={setSensors} onNext={() => setStage('calibrate')} />
      )}
      {stage === 'calibrate' && (
        <Calibration source={source} onDone={(b) => { setBaseline(b); setStage('brief') }} />
      )}
      {stage === 'brief' && (
        <TissueBrief exercise={exercise} difficulty={difficulty} onNext={() => setStage('active')} />
      )}
      {stage === 'active' && (
        <ActiveTraining exercise={exercise} difficulty={difficulty} baseline={baseline}
          source={source} onFinish={finish} />
      )}
      {stage === 'complete' && metrics && telemetry && (
        <Completion metrics={metrics} telemetry={telemetry} edgeDelta={saved?.edgeDelta ?? 0}
          session={saved} exercise={exercise} syncNote={syncNote}
          onNext={() => setStage('edge')} onAgain={() => setStage('select')} />
      )}
      {stage === 'edge' && saved && (
        <EdgeScoreScreen session={saved} onNext={() => setStage('board')} />
      )}
      {stage === 'board' && <LeaderboardUpdate gained={saved?.edgeDelta ?? 0} onAgain={() => setStage('select')} />}
    </div>
  )
}

// ── Screen 2 — Exercise selection ────────────────────────────
function ExerciseSelect({ exercise, setExercise, difficulty, setDifficulty, onNext }: {
  exercise: Exercise; setExercise: (e: Exercise) => void
  difficulty: Difficulty; setDifficulty: (d: Difficulty) => void; onNext: () => void
}) {
  return (
    <div className="stack gap-20">
      <div className="stack gap-10">
        {EXERCISES.map((e) => (
          <button key={e.exerciseId} className="chip chip--block" aria-pressed={e.exerciseId === exercise.exerciseId}
            style={{ padding: 15, alignItems: 'flex-start' }} onClick={() => setExercise(e)}>
            <span className="stack gap-4 grow">
              <span className="strong" style={{ color: 'var(--text)', fontSize: 15 }}>{e.name}</span>
              <span className="tiny faint" style={{ lineHeight: 1.45 }}>{e.blurb}</span>
            </span>
            <Icon.check className="chip__tick" width={17} height={17} data-on={e.exerciseId === exercise.exerciseId} />
          </button>
        ))}
      </div>

      <div className="stack gap-10">
        <div className="eyebrow">Difficulty</div>
        <div className="row gap-6">
          {DIFFICULTIES.map((d) => (
            <button key={d} className="chip grow" aria-pressed={d === difficulty}
              style={{ justifyContent: 'center', padding: '10px 6px', fontSize: 12 }}
              onClick={() => setDifficulty(d)}>{d}</button>
          ))}
        </div>
      </div>

      <Card className="stack gap-2">
        <Metric label="Expected duration" value={`${exercise.minutes} minutes`} />
        <Metric label="Tissue layers" value={exercise.layers} />
      </Card>

      <div className="stack gap-10">
        <div className="eyebrow">Skill focus</div>
        <div className="row gap-8 wrap">
          {exercise.skills.map((k) => <span key={k} className="badge badge--accent">{k}</span>)}
        </div>
      </div>

      <Button size="wide" onClick={onNext}>Select exercise</Button>
    </div>
  )
}

// ── Screen 3 — Sensor preparation ────────────────────────────
function SensorPrep({ status, setStatus, onNext }: {
  status: SensorStatus | null; setStatus: (s: SensorStatus) => void; onNext: () => void
}) {
  const [probing, setProbing] = useState(false)
  const caps = useMemo(() => capabilities(), [])
  const run = async () => { setProbing(true); setStatus(await probeSensors()); preloadHaptics(); setProbing(false) }

  useEffect(() => {
    // Android releases the motion sensors to the WebView without a prompt,
    // so the probe can run as soon as the step opens.
    if (!status) run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const rows: [string, string][] = [
    ['Gyroscope', status?.gyroscope ?? '…'],
    ['Accelerometer', status?.accelerometer ?? '…'],
    ['Haptic engine', status?.haptics ?? '…'],
  ]

  return (
    <div className="stack gap-20">
      <div>
        <h2>Prepare your device</h2>
        <p className="dim small mt-8">
          Synaptix will use your device&rsquo;s motion sensors to measure movement stability.
        </p>
      </div>

      <Card className="stack gap-2">
        {rows.map(([label, state]) => (
          <div className="metric" key={label}>
            <span className="small dim">{label}</span>
            <span className="row gap-8">
              {state === 'READY'
                ? <><Icon.check width={15} height={15} style={{ color: 'var(--good)' }} /><span className="small" style={{ color: 'var(--good)' }}>Ready</span></>
                : probing
                ? <span className="small faint">Checking…</span>
                : <span className="small" style={{ color: 'var(--watch)' }}>Unavailable</span>}
            </span>
          </div>
        ))}
      </Card>

      <Card className="card--quiet">
        <div className="eyebrow" style={{ marginBottom: 10 }}>Running on</div>
        <div className="row gap-8 wrap">
          <span className="badge badge--accent">{caps.platform}</span>
          <span className="badge">{caps.native ? 'native build' : 'browser'}</span>
        </div>
      </Card>

      <Card className="card--quiet">
        <div className="eyebrow" style={{ marginBottom: 10 }}>What we measure</div>
        <div className="row gap-8 wrap">
          {['Angular velocity', 'Acceleration', 'Deviation', 'Tremor frequency',
            'Path accuracy', 'Time', 'Correction frequency'].map((t) => (
            <span key={t} className="badge">{t}</span>
          ))}
        </div>
        <p className="tiny faint mt-12">
          Motion data stays in the training domain. It is never written to your health record.
        </p>
      </Card>

      <Button size="wide" disabled={!status} onClick={onNext}>Calibrate</Button>
    </div>
  )
}

// ── Screen 4 — Calibration ───────────────────────────────────
const CAL_MS = 3000

function Calibration({ source, onDone }: { source: SensorSource; onDone: (b: Baseline) => void }) {
  const [phase, setPhase] = useState<'hold' | 'processing' | 'failed'>('hold')
  const [left, setLeft] = useState(3)
  const stageRef = useRef<HTMLDivElement>(null)

  const begin = useCallback(() => {
    source.clear()
    source.start(stageRef.current)
    setPhase('hold'); setLeft(3)
    const tick = setInterval(() => { source.tick(); setLeft((l) => (l > 1 ? l - 1 : 1)) }, 60)
    const countdown = setInterval(() => setLeft((l) => Math.max(1, l - 1)), 1000)
    const end = setTimeout(() => {
      clearInterval(tick); clearInterval(countdown)
      setPhase('processing')
      setTimeout(() => {
        const b = computeBaseline(source.read(), CAL_MS)
        if (!b || b.quality < CALIBRATION_MIN_QUALITY) setPhase('failed')
        else onDone(b)
      }, 900)
    }, CAL_MS)
    return () => { clearInterval(tick); clearInterval(countdown); clearTimeout(end) }
  }, [source, onDone])

  useEffect(() => { const stop = begin(); return stop }, [begin])

  return (
    <div className="stack gap-20">
      {phase === 'hold' && (
        <>
          <div className="center"><h2>Hold steady</h2>
            <p className="dim small mt-8">Rest the device flat, or keep your pointer still.</p>
          </div>
          <div className="trainstage" ref={stageRef} style={{ aspectRatio: '1 / 0.9' }}>
            <div className="trainstage__target ring-pulse" style={{ left: '50%', top: '50%' }} />
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: 22, textAlign: 'center' }}>
              <div className="midnum">{left}</div>
              <div className="tiny faint mt-4">second{left === 1 ? '' : 's'}</div>
            </div>
          </div>
          <Card className="card--quiet">
            <div className="eyebrow" style={{ marginBottom: 8 }}>Capturing</div>
            <div className="row gap-6 wrap">
              {['Baseline orientation', 'Movement noise', 'Micro-movements', 'Device stability', 'Sampling quality'].map((t) => (
                <span key={t} className="badge">{t}</span>
              ))}
            </div>
          </Card>
        </>
      )}

      {phase === 'processing' && (
        <div className="stack gap-16 center" style={{ paddingTop: 120 }}>
          <div className="spinner" />
          <div className="small dim">Calibrating your baseline…</div>
        </div>
      )}

      {phase === 'failed' && (
        <div className="stack gap-20" style={{ paddingTop: 60 }}>
          <div className="center stack gap-12">
            <Icon.info width={34} height={34} style={{ color: 'var(--watch)', margin: '0 auto' }} />
            <h2>We couldn&rsquo;t get a stable baseline.</h2>
            <p className="dim small">
              That usually means the surface was moving. It is not a reflection of your technique.
            </p>
          </div>
          <Button onClick={begin}>Try again</Button>
        </div>
      )}
    </div>
  )
}

// ── Screen 5 — Tissue simulation brief ───────────────────────
function TissueBrief({ exercise, difficulty, onNext }: {
  exercise: Exercise; difficulty: Difficulty; onNext: () => void
}) {
  const layers = layersFor(exercise, difficulty)
  return (
    <div className="stack gap-20">
      <div>
        <span className="badge badge--good"><Icon.check width={12} height={12} /> Calibration complete</span>
        <h2 className="mt-12">Tissue Layer 1</h2>
        <p className="dim small mt-8">{layers[0].name}. Maintain your target path.</p>
      </div>

      <Card className="stack gap-14">
        <div className="eyebrow">Layered resistance</div>
        {layers.map((l, k) => (
          <div className="stack gap-6" key={l.index}>
            <div className="row between">
              <span className="small">{l.index}. {l.name}</span>
              <span className="mono tiny faint">{Math.round(l.resistance * 100)}%</span>
            </div>
            <div className="bar"><div className="bar__fill" style={{ width: `${l.resistance * 100}%`, opacity: k === 0 ? 1 : .4 }} /></div>
          </div>
        ))}
      </Card>

      <Card className="card--quiet">
        <p className="small dim">
          Resistance is communicated through haptics. As each layer engages, the feedback
          under your fingers changes — that is the signal, not the screen.
        </p>
      </Card>

      <Button size="wide" onClick={onNext}>Begin</Button>
    </div>
  )
}

// ── Screens 6 & 7 — Active training + layer events ───────────
function ActiveTraining({ exercise, difficulty, baseline, source, onFinish }: {
  exercise: Exercise; difficulty: Difficulty; baseline: Baseline | null
  source: SensorSource; onFinish: (t: RunTelemetry) => void
}) {
  const layers = useMemo(() => layersFor(exercise, difficulty), [exercise, difficulty])
  const durationMs = exercise.minutes * 60_000
  const stageRef = useRef<HTMLDivElement>(null)

  const [elapsed, setElapsed] = useState(0)
  const [layerIdx, setLayerIdx] = useState(0)
  const [target, setTarget] = useState({ x: 0.5, y: 0.5 })
  const [cursor, setCursor] = useState({ x: 0.5, y: 0.5 })
  const [stability, setStability] = useState(0.8)
  const [hits, setHits] = useState(0)
  const [misses, setMisses] = useState(0)
  const [pops, setPops] = useState<{ id: number; x: number; y: number }[]>([])
  // Drives the cursor's contact colour, so "am I on it?" is answerable at a
  // glance rather than inferred from two dots overlapping.
  const [onTarget, setOnTarget] = useState(false)
  // 0..1 through the current hold. Previously the only sign a hold was
  // counting was the pop at the end, so a hold that was progressing looked
  // exactly like one that was not registering at all.
  const [holdPct, setHoldPct] = useState(0)
  // Surfaced live: telling someone only at the end that their run did not
  // count would waste the whole session.
  const [inert, setInert] = useState(false)
  const [layerBanner, setLayerBanner] = useState<string | null>(null)

  const mechanic = useMemo(() => rulesFor(exercise.exerciseId).mechanic, [exercise.exerciseId])
  const path = useMemo(
    () => (mechanic === 'PATH' ? suturePath(difficulty) : []),
    [mechanic, difficulty],
  )
  const [nodeIdx, setNodeIdx] = useState(0)

  const dataRef = useRef({
    deviations: [] as number[], corrections: 0, lastDev: 0, dir: 0,
    holdMs: 0, popped: false,
    nodeIdx: 0, passes: 0, layersCleared: 0,
  })
  const startRef = useRef(performance.now())

  // Where the first target sits depends on the drill: the start of the
  // incision for a path, dead centre for a stillness hold.
  useEffect(() => {
    if (mechanic === 'PATH' && path.length) {
      dataRef.current.nodeIdx = 0
      setNodeIdx(0)
      setTarget(path[0])
    } else if (mechanic === 'HOLD') {
      setTarget({ x: 0.5, y: 0.5 })
    }
  }, [mechanic, path])

  // Attach the sensor source to the stage element.
  useEffect(() => {
    source.clear()
    source.start(stageRef.current)
    return () => source.stop()
  }, [source])

  // Main loop.
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const loop = () => {
      const now = performance.now()
      const dt = now - last
      last = now
      const el = now - startRef.current
      setElapsed(el)

      source.tick()
      const sample = source.latest()
      if (sample && baseline) {
        /*
         * Layered Resistance pushes back.
         *
         * The tissue offset is a deterministic wander scaled by the current
         * layer's resistance, so it can be anticipated and corrected against
         * with a steady hand. Previously "resistance" existed only as a
         * haptic amplitude and had no effect on play at all.
         */
        const push = mechanic === 'RESISTANCE'
          ? resistanceOffset(layers[layerIdx].resistance, el)
          : { x: 0, y: 0 }

        /*
         * Sensitivity is now a function of difficulty.
         *
         * The sensor reports raw degrees; tiltRange() says how many of them
         * span half the stage. Beginner needs 16 degrees to reach the edge,
         * Expert only 7, so the same wobble travels more than twice as far
         * and settling on a small target takes real control.
         *
         * Previously this was a flat 18 degrees for everyone, which is why
         * Expert felt no harder to steer than Beginner.
         */
        const range = tiltRange(difficulty)
        const nx = Math.max(0, Math.min(1, 0.5 + ((sample.x - baseline.originX) / range) * 0.5 + push.x))
        const ny = Math.max(0, Math.min(1, 0.5 + ((sample.y - baseline.originY) / range) * 0.5 + push.y))
        setCursor({ x: nx, y: ny })

        const dev = Math.hypot(nx - target.x, ny - target.y)
        const d = dataRef.current
        d.deviations.push(dev)
        // A correction = a reversal in the direction of error.
        const dir = Math.sign(dev - d.lastDev)
        if (dir !== 0 && d.dir !== 0 && dir !== d.dir) d.corrections++
        d.dir = dir
        d.lastDev = dev

        setStability((sv) => sv * 0.94 + Math.max(0, 1 - dev * 2.4) * 0.06)

        // Layered-resistance haptic bed.
        if (Math.random() < 0.06) haptics.continuous(layers[layerIdx].resistance)

        /*
         * Target interaction, per mechanic.
         *
         * All three exercises previously ran this identical branch: hold
         * near a randomly placed dot, pop, jump somewhere else at random.
         * The names promised three different drills and delivered one.
         */
        const tol =
          mechanic === 'HOLD'
            ? holdTolerance(difficulty, d.holdMs / layers[layerIdx].targetHoldMs)
            : mechanic === 'PATH'
              ? pathTolerance(difficulty)
              : 0.09

        setOnTarget(dev < tol)
        setHoldPct(Math.min(1, d.holdMs / layers[layerIdx].targetHoldMs))

        if (dev < tol) {
          d.holdMs += dt
          if (d.holdMs > layers[layerIdx].targetHoldMs && !d.popped) {
            d.popped = true
            haptics.pop()
            setHits((h) => h + 1)
            const id = Math.random()
            setPops((p) => [...p, { id, x: target.x, y: target.y }])
            setTimeout(() => setPops((p) => p.filter((q) => q.id !== id)), 620)

            if (mechanic === 'PATH') {
              // Advance ALONG the incision, in order. Reaching the last node
              // completes a pass and starts the next one from the top.
              setTimeout(() => {
                d.holdMs = 0; d.popped = false
                d.nodeIdx = (d.nodeIdx + 1) % path.length
                if (d.nodeIdx === 0) d.passes += 1
                setNodeIdx(d.nodeIdx)
                setTarget(path[d.nodeIdx])
              }, 240)
            } else if (mechanic === 'HOLD') {
              // The target does not move. That is the entire drill: the
              // tolerance ring shrinks instead, so staying put gets harder.
              setTimeout(() => { d.holdMs = 0; d.popped = false }, 420)
            } else {
              setTimeout(() => {
                d.holdMs = 0; d.popped = false
                setTarget({ x: 0.25 + Math.random() * 0.5, y: 0.25 + Math.random() * 0.5 })
              }, 420)
            }
          }
        } else if (d.holdMs > 0) {
          /*
           * Breaking contact is now a MISS, not a silent rewind.
           *
           * misses was only ever incremented when the user abandoned the
           * session, so hitRate was permanently 1.0 and contributed a flat
           * +30 to precision for everyone. Counting a broken hold makes the
           * completion term mean something.
           */
          const wasCommitted = d.holdMs > layers[layerIdx].targetHoldMs * 0.35
          d.holdMs = Math.max(0, d.holdMs - dt * 1.6)
          if (wasCommitted && d.holdMs === 0 && !d.popped) {
            setMisses((m) => m + 1)
            haptics.layerChange(1)
          }
        }
      }

      // Sampled periodically: is the device actually being held?
      if (Math.random() < 0.01) setInert(looksUnattended(source.read()))

      /*
       * Layer progression is EARNED.
       *
       * It used to be floor(elapsed / duration * layers.length) - a timer.
       * Every trainee cleared every layer by waiting, so layersCleared was a
       * participation count and fed a meaningless bonus into the Edge Score.
       * A layer now advances on completed reps, so clearing all of them is
       * a statement about the run.
       */
      const repsPerLayer = mechanic === 'PATH' ? 1 : 3
      const earned = Math.min(
        layers.length - 1,
        Math.floor((mechanic === 'PATH' ? dataRef.current.passes : hits) / repsPerLayer),
      )
      if (earned !== layerIdx) {
        setLayerIdx(earned)
        dataRef.current.layersCleared = Math.max(dataRef.current.layersCleared, earned)
        haptics.layerChange(earned + 1)
        setLayerBanner(`Layer ${earned + 1} — ${layers[earned].name}`)
        setTimeout(() => setLayerBanner(null), 1900)
      }

      if (el >= durationMs) {
        onFinish({
          deviations: dataRef.current.deviations,
          corrections: dataRef.current.corrections,
          hits, misses,
          durationMs: el,
          samples: source.read(),
          layersCleared: dataRef.current.layersCleared + 1,
          difficulty,
          exerciseId: exercise.exerciseId,
        })
        return
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [baseline, difficulty, durationMs, exercise.exerciseId, hits, layerIdx, layers, mechanic, misses, onFinish, path, source, target])

  const remaining = Math.max(0, durationMs - elapsed)
  const mm = String(Math.floor(remaining / 60000)).padStart(2, '0')
  const ss = String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0')

  /*
   * Stopping is finishing, not abandoning.
   *
   * The Stop button at the top of this screen used to call onAbort, which
   * navigated back to the Train tab and recorded nothing: no session, no
   * score, no trace that the trainee had done anything. That was reported as
   * "if the user clicks end, it just stops and nothing is recorded", and it is
   * the wrong behaviour for a training log - a run that happened, happened.
   *
   * Both stop buttons now end the run the same way and hand back whatever
   * telemetry exists, tagged endedEarly so the database and the reviewer can
   * tell a stopped run from a completed one. Everything below twenty seconds is
   * still kept, because a short run is a short run, not a lie.
   */
  const stopRun = () => onFinish({
    deviations: dataRef.current.deviations,
    corrections: dataRef.current.corrections,
    hits, misses: misses + 1,
    durationMs: Math.max(1000, Math.round(elapsed)),
    samples: source.read(),
    layersCleared: dataRef.current.layersCleared,
    difficulty,
    exerciseId: exercise.exerciseId,
    endedEarly: true,
  })

  return (
    <div className="stack gap-16" style={{ paddingTop: 8 }}>
      {/* Minimal UI. Attention belongs on the procedure. */}
      <div className="row between" style={{ padding: '0 2px' }}>
        <span className="eyebrow">Target</span>
        <button className="btn btn--quiet btn--sm" onClick={stopRun}>Stop</button>
      </div>

      <div className="trainstage" ref={stageRef} style={{ aspectRatio: '1 / 1.16' }}>
        <svg className="crosshair" viewBox="0 0 100 100" preserveAspectRatio="none">
          <line x1="50" y1="0" x2="50" y2="100" stroke="currentColor" strokeWidth=".3" />
          <line x1="0" y1="50" x2="100" y2="50" stroke="currentColor" strokeWidth=".3" />
        </svg>

        {/* The incision line. Without something to follow, "Suture Path" is
            just scattered dots - which is exactly what it used to be. Nodes
            already passed are dimmed so the direction of travel is obvious. */}
        {mechanic === 'PATH' && (
          <svg className="trainstage__path" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <polyline
              points={path.map((n) => `${n.x * 100},${n.y * 100}`).join(' ')}
              fill="none" stroke="currentColor" strokeWidth="0.6"
              strokeDasharray="2 2" opacity="0.45"
              vectorEffect="non-scaling-stroke"
            />
            {path.map((n, i) => (
              <circle key={i} cx={n.x * 100} cy={n.y * 100} r="1.1"
                fill="currentColor" opacity={i < nodeIdx ? 0.18 : i === nodeIdx ? 0.9 : 0.4} />
            ))}
          </svg>
        )}

        {/* Tremor Hold shows the tolerance ring closing in, so the trainee
            can see the drill getting harder rather than just failing. */}
        {mechanic === 'HOLD' && (
          <div className="trainstage__tolerance"
            style={{
              left: `${target.x * 100}%`, top: `${target.y * 100}%`,
              width: `${holdTolerance(difficulty, 0) * 200}%`,
              aspectRatio: '1',
            }} />
        )}

        <div className="trainstage__target" style={{ left: `${target.x * 100}%`, top: `${target.y * 100}%` }} />
        <div className="trainstage__cursor" data-on={onTarget}
          style={{ left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%` }} />

        {/* Hold progress, drawn on the cursor. Makes "it is counting" and
            "it is not registering" visibly different states. */}
        {holdPct > 0.02 && (
          <div className="trainstage__hold"
            style={{
              left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%`,
              background: `conic-gradient(var(--good) ${holdPct * 360}deg, transparent 0)`,
            }} />
        )}

        {pops.map((p) => (
          <span className="pop" key={p.id} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>PRECISION HIT</span>
        ))}

        {layerBanner && (
          <div style={{
            position: 'absolute', top: 18, left: '50%', transform: 'translateX(-50%)',
            background: '#05070ce6', border: '1px solid var(--line)', borderRadius: 10,
            padding: '8px 14px', fontSize: 12, fontWeight: 650, letterSpacing: '.04em',
            color: 'var(--accent)', animation: 'rise .3s var(--ease)', whiteSpace: 'nowrap',
          }}>{layerBanner}</div>
        )}

        {inert && (
          <div className="trainstage__inert">
            Hold the device. A phone resting on a surface does not score.
          </div>
        )}

        <div className="trainstage__hud">
          <div className="stack gap-6">
            <span className="eyebrow">Stability</span>
            <div className="blocks" style={{ width: 92 }}>
              {Array.from({ length: 8 }, (_, i) => <span key={i} data-on={i < Math.round(stability * 8)} />)}
            </div>
          </div>
          <div className="mono" style={{ fontSize: 24, fontWeight: 650 }}>{mm}:{ss}</div>
        </div>
      </div>

      <div className="row between" style={{ padding: '0 4px' }}>
        <span className="tiny faint">Layer {layerIdx + 1} of {layers.length}</span>
        <span className="tiny faint">{hits} precision hit{hits === 1 ? '' : 's'}</span>
      </div>

      <Button variant="quiet" onClick={stopRun}>Finish early</Button>
    </div>
  )
}

// ── Screen 8 — Completion (no leaderboard yet) ───────────────
function Completion({ metrics, telemetry, edgeDelta, session, exercise, syncNote, onNext, onAgain }: {
  metrics: TrainingMetrics; telemetry: RunTelemetry; edgeDelta: number
  session: TrainingSession | null; exercise: Exercise; syncNote: string
  onNext: () => void; onAgain: () => void
}) {
  /*
   * The coaching note: computed from the run's own metrics, on the device.
   * No network, no key, no cost - see lib/coach.
   */
  const note = useMemo(
    () => (session ? coachNoteFor(session, exercise) : ''),
    [session, exercise],
  )

  return (
    <div className="stack gap-20">
      <div className="center stack gap-6" style={{ paddingTop: 14 }}>
        <div className="eyebrow">
          {telemetry.endedEarly ? 'Run stopped and scored' : 'Training complete'}
        </div>
        <div className="bignum mt-12" style={{ color: 'var(--accent)' }}>{metrics.precision}%</div>
        <div className="eyebrow">Precision</div>
      </div>

      <Card className="stack gap-2">
        <Metric label="Stability" value={metrics.stability} />
        <Metric label="Accuracy" value={metrics.accuracy} />
        <Metric label="Control" value={metrics.control} />
        <Metric label="Consistency" value={metrics.consistency} />
      </Card>

      {note && (
        <Card className="card--accent stack gap-6">
          <div className="row between">
            <span className="eyebrow">Coach</span>
            <span className="tiny faint">from your metrics</span>
          </div>
          <p className="small" style={{ lineHeight: 1.5 }}>{note}</p>
        </Card>
      )}

      <Card className="card--accent center">
        <div className="eyebrow">Edge Score</div>
        <div className="midnum mt-8" style={{ color: 'var(--good)' }}>+{edgeDelta}</div>
      </Card>

      {syncNote && (
        <Card className="card--quiet">
          <p className="tiny" style={{ color: 'var(--watch)' }}>{syncNote}</p>
        </Card>
      )}

      <Card className="card--quiet stack gap-2">
        <Metric label="Tremor frequency" value={`${metrics.tremorHz} Hz`} />
        <Metric label="Corrections" value={metrics.corrections} />
        <Metric label="Mean path deviation" value={metrics.pathDeviation} />
        <Metric label="Layers cleared" value={`${telemetry.layersCleared}`} />
      </Card>

      <Button size="wide" onClick={onNext}>View results</Button>
      <Button variant="ghost" onClick={onAgain}>Train again</Button>
    </div>
  )
}

// ── Screen 9 — Edge Score explanation ────────────────────────
function EdgeScoreScreen({ session, onNext }: { session: TrainingSession; onNext: () => void }) {
  const s = useApp()
  return (
    <div className="stack gap-20">
      <div className="center stack gap-6" style={{ paddingTop: 10 }}>
        <div className="eyebrow">Edge Score</div>
        <div className="bignum mt-8">{s.training.identity?.edgeScore ?? 0}</div>
      </div>

      <Card className="stack gap-14">
        <div className="eyebrow">Why it changed</div>
        {session.breakdown.map((b) => (
          <div className="row between" key={b.label}>
            <span className="small dim">{b.label}</span>
            <span className="mono strong" style={{ color: 'var(--good)' }}>+{b.value}</span>
          </div>
        ))}
        <div style={{ height: 1, background: 'var(--line)' }} />
        <div className="row between">
          <span className="small strong">Total</span>
          <span className="mono strong" style={{ color: 'var(--good)' }}>+{session.edgeDelta}</span>
        </div>
      </Card>

      <Card className="card--quiet">
        <p className="small dim">
          Every point is attributable to something you did. No hidden weighting.
        </p>
      </Card>

      <Button size="wide" onClick={onNext}>Continue</Button>
    </div>
  )
}

// ── Screen 10 — Leaderboard update ───────────────────────────
function LeaderboardUpdate({ gained, onAgain }: { gained: number; onAgain: () => void }) {
  const nav = useNavigate()
  const s = useApp()
  const ti = s.training.identity
  const unlocked = professionalFeaturesUnlocked(s.identity?.verificationStatus)
  // Real board when a backend is configured; the old local array otherwise.
  const { rows, rank: myRank } = useBoard(ti)
  const window4 = rows.slice(Math.max(0, myRank - 3), myRank + 2)
  const moved = Math.max(0, Math.round(gained / 8))

  if (!unlocked) {
    return (
      <div className="stack gap-20" style={{ paddingTop: 30 }}>
        <div className="center stack gap-12">
          <Icon.lock width={32} height={32} style={{ color: 'var(--watch)', margin: '0 auto' }} />
          <h2>Your score is saved</h2>
          <p className="dim small">
            Cohort rankings unlock once your institution verification completes. Your
            progress is being recorded in the meantime.
          </p>
        </div>
        <Button onClick={() => nav('/app/profile/verification')}>Check verification status</Button>
        <Button variant="ghost" onClick={onAgain}>Train again</Button>
      </div>
    )
  }

  return (
    <div className="stack gap-20">
      <div className="center stack gap-8" style={{ paddingTop: 10 }}>
        <Icon.trophy width={30} height={30} style={{ color: 'var(--accent)', margin: '0 auto' }} />
        <h2>{moved > 0 ? `You moved up ${moved} place${moved === 1 ? '' : 's'}` : 'Your position held'}</h2>
      </div>

      <Card className="stack gap-2">
        {window4.map((r) => (
          <div className="metric" key={r.rank} style={{ padding: '11px 0' }}>
            <span className="row gap-12">
              <span className="mono faint" style={{ width: 26 }}>#{r.rank}</span>
              <span className={`small ${r.isYou ? 'strong' : 'dim'}`} style={r.isYou ? { color: 'var(--accent)' } : undefined}>
                {r.isYou ? 'YOU' : r.handle}
              </span>
              {r.isYou && moved > 0 && <span style={{ color: 'var(--good)' }}>↑</span>}
            </span>
            <span className="mono small">{r.edgeScore}</span>
          </div>
        ))}
      </Card>

      <Card className="card--quiet">
        <p className="tiny faint">
          Leaderboards show a training handle and an Edge Score. Nothing from your health
          record can ever appear here.
        </p>
      </Card>

      <Button size="wide" onClick={onAgain}>Continue training</Button>
      <Button variant="ghost" onClick={() => nav('/app/train/scores')}>View all scores</Button>
    </div>
  )
}
