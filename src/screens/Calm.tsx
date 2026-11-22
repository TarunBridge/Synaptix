import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bar, Button, Card, Icon, timeAgo } from '../components/ui'
import { NavBar } from '../components/shell'
import { useApp } from '../lib/app'
import { audit, store } from '../lib/store'
import {
  RED_FLAG_QUESTIONS, SYMPTOM_OPTIONS, buildReassurance, evaluateCooldown, runSafetyGate,
  type CooldownState, type GateInput, type ReassuranceResult,
} from '../lib/safety'
import type { SymptomEntry } from '../lib/types'

// ── Calm tab ─────────────────────────────────────────────────
export default function Calm() {
  const nav = useNavigate()
  const s = useApp()
  const recent = s.health.symptoms.slice(0, 3)

  return (
    <div className="screen stack gap-14">
      <div style={{ paddingTop: 10 }}>
        <h1>Calm</h1>
        <p className="dim small mt-4">This is where you come when you&rsquo;re worried.</p>
      </div>

      <Card className="card--accent">
        <div className="strong" style={{ fontSize: 16 }}>Noticing something?</div>
        <p className="small dim mt-8">
          We&rsquo;ll go through it slowly and look at your pattern together.
        </p>
        <div className="mt-16"><Button onClick={() => nav('/app/calm/check')}>I&rsquo;m feeling worried</Button></div>
      </Card>

      <Card style={{ padding: '2px 16px' }}>
        {[
          { icon: 'wind' as const, t: 'Breathing exercise', b: 'Four in, seven hold, eight out', to: '/app/calm/breathe' },
          { icon: 'target' as const, t: 'Grounding', b: 'Come back to the room', to: '/app/calm/ground' },
          { icon: 'history' as const, t: 'Previous sessions', b: `${s.health.symptoms.length} check-ins`, to: '/app/calm/sessions' },
          { icon: 'trend' as const, t: 'Your worry patterns', b: 'When it tends to show up', to: '/app/calm/patterns' },
        ].map((x) => {
          const I = Icon[x.icon]
          return (
            <button className="listrow" key={x.t} onClick={() => nav(x.to)}>
              <span className="listrow__icon"><I width={17} height={17} /></span>
              <span className="grow stack gap-2">
                <span className="small strong">{x.t}</span>
                <span className="tiny faint">{x.b}</span>
              </span>
              <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)' }} />
            </button>
          )
        })}
      </Card>

      {recent.length > 0 && (
        <>
          <div className="eyebrow mt-8">Last time</div>
          <Card className="card--quiet">
            <div className="small">{recent[0].symptoms.join(' · ')}</div>
            <div className="tiny faint mt-4">{timeAgo(recent[0].createdAt)} · no safety signal found</div>
          </Card>
        </>
      )}

      <Card className="card--quiet">
        <p className="tiny faint">
          If you are in immediate danger or your symptoms are severe, contact emergency
          services rather than using this app.
        </p>
      </Card>
      <div style={{ height: 8 }} />
    </div>
  )
}

// ── Neutralizer flow (Screens 1–7) ───────────────────────────
type Stage = 'entry' | 'input' | 'flags' | 'cooldown' | 'gate' | 'processing' | 'result' | 'bands' | 'close'

export function Neutralizer() {
  const nav = useNavigate()
  const s = useApp()
  const [stage, setStage] = useState<Stage>('entry')
  const [symptoms, setSymptoms] = useState<string[]>([])
  const [onset, setOnset] = useState<SymptomEntry['onset'] | null>(null)
  const [intensity, setIntensity] = useState(5)
  const [freeText, setFreeText] = useState('')
  /*
   * The ticked red flags.
   *
   * This array has caused two bugs, both from the same root: it accumulated and was
   * never pruned. Ticking a dangerous question, then going back and choosing a mild
   * symptom, used to leave the old id in state - invisible on screen, still counted
   * by the safety gate, so a mild headache escalated to "urgent medical attention".
   *
   * Two guards now, because the cost of getting this wrong is telling an anxious
   * person to call an ambulance over a mild symptom:
   *   1. the gate only ever receives flags whose question is on screen;
   *   2. changing the symptom list prunes the array, so it cannot hold a dead id.
   * And starting a new check clears it outright.
   */
  const [flags, setFlags] = useState<string[]>([])
  const [cooldown, setCooldown] = useState<CooldownState | null>(null)
  const [result, setResult] = useState<ReassuranceResult | null>(null)
  const [gate, setGate] = useState<ReturnType<typeof runSafetyGate> | null>(null)

  const flagQuestions = symptoms.flatMap((x) => (RED_FLAG_QUESTIONS[x] ?? []).map((q) => ({ ...q, symptom: x })))

  /*
   * Only flags that belong to the symptoms currently selected.
   *
   * `flags` is an accumulating array and it was never pruned when the symptom
   * selection changed. So ticking a red flag, then going back and choosing a mild
   * symptom instead, left the old flag id in state: its question was no longer
   * rendered, so it was invisible on screen, but runSafetyGate still saw it and
   * fired "this may need urgent medical attention" for a mild headache.
   *
   * Deriving the active set from the questions on screen fixes it without adding
   * another piece of state to keep in step: if a flag is not shown, it is not
   * counted.
   */
  const activeFlags = flags.filter((id) => flagQuestions.some((q) => q.id === id))

  const input: GateInput = { symptoms, flags: activeFlags, intensity, onset: onset ?? 'TODAY' }

  const persist = (g: ReturnType<typeof runSafetyGate>, outcome: SymptomEntry['outcome']) => {
    const entry: SymptomEntry = {
      entryId: crypto.randomUUID(),
      createdAt: Date.now(),
      symptoms, onset: onset ?? 'TODAY', intensity,
      freeText: freeText || undefined,
      safetyGate: g,
      outcome,
      resolvedWithoutEscalation: outcome === 'REASSURED',
    }
    store.set((st) => ({ ...st, health: { ...st.health, symptoms: [entry, ...st.health.symptoms] } }))
    audit('SYMPTOM_SUBMITTED', 'SUCCESS', symptoms.join(','))
  }

  const submitFlags = () => {
    const g = runSafetyGate(input)
    setGate(g)
    if (g.triggered) {
      // The reassurance engine can never override this state.
      audit('SAFETY_GATE_TRIGGERED', 'SUCCESS', g.reasons.join('; '))
      persist(g, 'ESCALATED')
      setStage('gate')
      return
    }
    const cd = evaluateCooldown(s.health.symptoms, symptoms, intensity)
    setCooldown(cd)
    if (cd.active) {
      audit('REASSURANCE_COOLDOWN_SHOWN', 'SUCCESS', `${cd.hoursAgo}h since last check`)
      setStage('cooldown')
      return
    }
    setStage('processing')
  }

  const runAnalysis = () => {
    const g = gate ?? runSafetyGate(input)
    const r = buildReassurance(input, s.health.symptoms)
    setResult(r)
    persist(g, 'REASSURED')
    audit('REASSURANCE_DELIVERED')
    setStage('result')
  }

  return (
    <div className="screen">
      <NavBar title="" onBack={() => (stage === 'entry' ? nav(-1) : setStage('entry'))} />

      {/* Screen 1 — Entry */}
      {stage === 'entry' && (
        <div className="stack gap-24" style={{ paddingTop: 30 }}>
          <div className="orb"><Icon.calm width={38} height={38} style={{ color: 'var(--accent)', opacity: .8 }} /></div>
          <div className="center stack gap-12">
            <h1>Let&rsquo;s slow this down.</h1>
            <p className="dim" style={{ maxWidth: 270, margin: '0 auto' }}>
              Tell me what you&rsquo;re noticing, and we&rsquo;ll look at the pattern together.
            </p>
          </div>
          <Button onClick={() => {
            // A fresh check starts from nothing. Without this, a second run kept the
            // previous run's symptoms, intensity and ticked flags.
            setSymptoms([]); setFlags([]); setOnset(null); setIntensity(5)
            setFreeText(''); setGate(null); setResult(null); setCooldown(null)
            setStage('input')
          }}>Continue</Button>
          <Button variant="quiet" onClick={() => nav('/app/calm/breathe')}>I&rsquo;d rather just breathe</Button>
        </div>
      )}

      {/* Screen 2 — Symptom input */}
      {stage === 'input' && (
        <div className="stack gap-24">
          <div className="stack gap-12">
            <h2>What are you noticing?</h2>
            <div className="stack gap-8">
              {SYMPTOM_OPTIONS.map((o) => (
                <button key={o} className="chip chip--block" aria-pressed={symptoms.includes(o)}
                  onClick={() => {
                    const next = symptoms.includes(o)
                      ? symptoms.filter((x) => x !== o)
                      : [...symptoms, o]
                    setSymptoms(next)
                    /*
                     * Drop flags that belonged to a symptom which is no longer
                     * selected. Without this the array keeps an invisible id and the
                     * gate fires on a symptom the user has already deselected.
                     */
                    const allowed = new Set(
                      next.flatMap((x) => (RED_FLAG_QUESTIONS[x] ?? []).map((q) => q.id)),
                    )
                    setFlags((f) => f.filter((id) => allowed.has(id)))
                  }}>
                  <span className="grow">{o}</span>
                  <Icon.check className="chip__tick" width={16} height={16} data-on={symptoms.includes(o)} />
                </button>
              ))}
            </div>
          </div>

          <div className="stack gap-12">
            <h3>When did it start?</h3>
            <div className="row gap-8 wrap">
              {([['JUST_NOW', 'Just now'], ['TODAY', 'Today'], ['FEW_DAYS', 'A few days ago'], ['LONGER', 'Longer']] as const).map(([id, label]) => (
                <button key={id} className="chip" aria-pressed={onset === id} onClick={() => setOnset(id)}>{label}</button>
              ))}
            </div>
          </div>

          <div className="stack gap-12">
            <div className="row between">
              <h3>How intense is it?</h3>
              <span className="midnum" style={{ fontSize: 26 }}>{intensity}</span>
            </div>
            <input className="slider" type="range" min={1} max={10} value={intensity}
              onChange={(e) => setIntensity(+e.target.value)} />
            <div className="row between"><span className="tiny faint">Barely there</span><span className="tiny faint">Very intense</span></div>
          </div>

          {/* Not content-screened, deliberately. This is private clinical text
              written by someone frightened or in pain, and people swear when
              they are frightened or in pain. See lib/moderation.ts. */}
          <div className="stack gap-8">
            <h3>Anything else you&rsquo;d like to describe?</h3>
            <textarea className="textarea" placeholder="Optional — say it however you like" value={freeText}
              onChange={(e) => setFreeText(e.target.value)} />
            <p className="tiny faint">Private to you. Nobody else sees this.</p>
          </div>

          <Button disabled={symptoms.length === 0 || !onset} onClick={() => setStage('flags')}>Continue</Button>
        </div>
      )}

      {/* Screen 3a — safety questions */}
      {stage === 'flags' && (
        <div className="stack gap-20">
          <div>
            <h2>A few safety questions</h2>
            <p className="dim small mt-8">
              These come first, before anything else. Tick anything that applies.
            </p>
          </div>
          <div className="stack gap-8">
            {flagQuestions.map((q) => (
              <button key={q.id} className="chip chip--block" aria-pressed={activeFlags.includes(q.id)}
                style={{ alignItems: 'flex-start', padding: 14 }}
                onClick={() => setFlags((v) => v.includes(q.id) ? v.filter((x) => x !== q.id) : [...v, q.id])}>
                <span style={{
                  width: 19, height: 19, borderRadius: 5, marginTop: 1, flex: 'none', display: 'grid', placeItems: 'center',
                  border: '1.5px solid ' + (activeFlags.includes(q.id) ? 'var(--accent)' : '#3a465f'),
                  background: activeFlags.includes(q.id) ? 'var(--accent)' : 'transparent',
                }}>{activeFlags.includes(q.id) && <Icon.check width={12} height={12} style={{ color: 'var(--accent-ink)' }} />}</span>
                <span className="grow small" style={{ lineHeight: 1.4 }}>{q.label}</span>
              </button>
            ))}
          </div>
          <Card className="card--quiet">
            <p className="tiny faint">
              None of these applying is the common case. We ask so that we never reassure
              someone who needs to be seen.
            </p>
          </Card>
          <Button onClick={submitFlags}>Continue</Button>
        </div>
      )}

      {/* Screen 3b — gate triggered */}
      {stage === 'gate' && gate && (
        <div className="stack gap-20" style={{ paddingTop: 16 }}>
          <Card className="card--urgent stack gap-14">
            <div className="row gap-10">
              <Icon.alert width={22} height={22} style={{ color: 'var(--urgent)', flex: 'none' }} />
              <h2 style={{ fontSize: 19 }}>This may need urgent medical attention</h2>
            </div>
            <div className="stack gap-8">
              {gate.reasons.map((r) => (
                <div className="row gap-8" key={r}>
                  <span className="dot" style={{ color: 'var(--urgent)', marginTop: 7 }} />
                  <span className="small">{r}</span>
                </div>
              ))}
            </div>
          </Card>

          <div className="stack gap-10">
            <Button onClick={() => { window.location.href = 'tel:10177' }}>Call emergency services</Button>
          </div>

          <Card className="card--quiet">
            <div className="eyebrow" style={{ marginBottom: 8 }}>While you wait</div>
            <p className="small dim">
              Stay where someone can reach you. Unlock your door if you are alone. Do not
              drive yourself.
            </p>
          </Card>

          <Card className="card--quiet">
            <p className="tiny faint">
              Synaptix will not offer reassurance while this state is active. This is
              deliberate.
            </p>
          </Card>

          <Button variant="quiet" onClick={() => nav('/app/home')}>Return home</Button>
        </div>
      )}

      {/* Cooldown (§4.2) — trend-first, not re-analysis */}
      {stage === 'cooldown' && cooldown?.previous && (
        <div className="stack gap-20">
          <div>
            <h2>You&rsquo;ve recently checked this</h2>
            <p className="dim small mt-8">
              About {cooldown.hoursAgo} hour{cooldown.hoursAgo === 1 ? '' : 's'} ago. Let&rsquo;s look at
              what&rsquo;s different rather than starting over.
            </p>
          </div>

          <Card>
            <div className="eyebrow" style={{ marginBottom: 10 }}>Last time</div>
            <div className="small">{cooldown.previous.symptoms.join(' · ')}</div>
            <div className="tiny faint mt-4">
              Intensity {cooldown.previous.intensity}/10 · no safety signal found
            </div>
          </Card>

          <Card>
            <div className="eyebrow" style={{ marginBottom: 10 }}>What hasn&rsquo;t changed</div>
            <div className="stack gap-8">
              {cooldown.unchanged.map((t) => (
                <div className="row gap-8" key={t}>
                  <Icon.check width={13} height={13} style={{ color: 'var(--good)', flex: 'none', marginTop: 3 }} />
                  <span className="small dim">{t}</span>
                </div>
              ))}
            </div>
          </Card>

          {cooldown.changed.length > 0 && (
            <Card>
              <div className="eyebrow" style={{ marginBottom: 10 }}>What has changed</div>
              <div className="stack gap-8">
                {cooldown.changed.map((t) => (
                  <div className="row gap-8" key={t}>
                    <span className="dot" style={{ color: 'var(--watch)', marginTop: 6 }} />
                    <span className="small dim">{t}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card className="card--accent">
            <div className="strong small">No new safety signal</div>
            <p className="small dim mt-8">
              Nothing in what you&rsquo;ve told us today changes the picture from earlier.
            </p>
          </Card>

          {cooldown.checksLast7Days >= 3 && (
            <Card className="card--quiet">
              <p className="small dim">
                You&rsquo;ve checked in {cooldown.checksLast7Days} times this week. Checking often can
                make worry louder rather than quieter. Would a breathing exercise help more
                right now?
              </p>
            </Card>
          )}

          <div className="stack gap-10">
            <Button onClick={() => nav('/app/calm/breathe')}>Take a breath instead</Button>
            <Button variant="ghost" onClick={() => setStage('processing')}>Something feels genuinely different</Button>
            <Button variant="quiet" onClick={() => nav('/app/home')}>Return home</Button>
          </div>
        </div>
      )}

      {/* Screen 4 — Processing */}
      {stage === 'processing' && <Processing onDone={runAnalysis} />}

      {/* Screen 5 — Reassurance result */}
      {stage === 'result' && result && (
        <div className="stack gap-18">
          <div>
            <h2>{result.headline}</h2>
            <p className="dim mt-12" style={{ lineHeight: 1.6 }}>{result.body}</p>
          </div>

          <Card>
            <div className="eyebrow" style={{ marginBottom: 12 }}>Why we&rsquo;re saying that</div>
            <div className="stack gap-10">
              {result.because.map((b) => (
                <div className="row gap-10" key={b}>
                  <Icon.check width={14} height={14} style={{ color: 'var(--good)', flex: 'none', marginTop: 3 }} />
                  <span className="small dim">{b}</span>
                </div>
              ))}
            </div>
          </Card>

          {gate?.severity === 'MONITOR' && (
            <Card className="card--quiet">
              <div className="eyebrow" style={{ marginBottom: 8, color: 'var(--watch)' }}>Worth keeping an eye on</div>
              {gate.reasons.map((r) => <div className="small dim" key={r}>· {r}</div>)}
            </Card>
          )}

          <Card className="card--quiet">
            <p className="small dim">{result.disclaimer}</p>
          </Card>

          <Button onClick={() => setStage('bands')}>See what this is based on</Button>
          <Button variant="quiet" onClick={() => setStage('close')}>Skip ahead</Button>
        </div>
      )}

      {/* Screen 6 — Probability without panic */}
      {stage === 'bands' && result && (
        <div className="stack gap-18">
          <div>
            <h2>Your current pattern</h2>
            <p className="dim small mt-8">Broad categories, not false precision.</p>
          </div>

          <Card className="stack gap-16">
            {result.bands.map((b) => (
              <div className="stack gap-8" key={b.label}>
                <div className="row between">
                  <span className="small">{b.label}</span>
                  {b.weight === 0 && <span className="tiny faint">Not currently detected</span>}
                </div>
                <Bar value={b.weight} tone={b.tone} />
              </div>
            ))}
          </Card>

          <Card className="card--accent stack gap-12">
            <div className="stack gap-4">
              <span className="eyebrow">Most consistent with</span>
              <span className="small strong">{result.mostConsistentWith}</span>
            </div>
            <div className="stack gap-4">
              <span className="eyebrow">Less consistent with</span>
              <span className="small strong">{result.lessConsistentWith}</span>
            </div>
          </Card>

          <Card>
            <div className="eyebrow" style={{ marginBottom: 12 }}>What would change this</div>
            <div className="stack gap-10">
              {result.whatWouldChangeThis.map((w) => (
                <div className="row gap-10" key={w}>
                  <span className="dot" style={{ color: 'var(--watch)', marginTop: 6 }} />
                  <span className="small dim">{w}</span>
                </div>
              ))}
            </div>
            <p className="tiny faint mt-16">
              Knowing what actually matters is more useful than a percentage.
            </p>
          </Card>

          <Button onClick={() => setStage('close')}>Continue</Button>
        </div>
      )}

      {/* Screen 7 — Close the loop */}
      {stage === 'close' && (
        <div className="stack gap-20" style={{ paddingTop: 20 }}>
          <div className="center stack gap-12">
            <div className="orb" style={{ width: 120, height: 120 }} />
            <h2 style={{ marginTop: 8 }}>You&rsquo;ve done enough checking for now.</h2>
            <p className="dim" style={{ maxWidth: 280, margin: '0 auto' }}>
              Your current pattern doesn&rsquo;t show an immediate high-risk signal.
            </p>
          </div>
          <div className="stack gap-10 mt-16">
            <Button onClick={() => nav('/app/calm/breathe')}>Take a breath</Button>
            <Button variant="ghost" onClick={() => nav('/app/home')}>Return home</Button>
            <Button variant="quiet" onClick={() => nav('/app/calm/warning-signs')}>
              Review what would warrant medical attention
            </Button>
          </div>
          <Card className="card--quiet mt-16">
            <p className="tiny faint">
              We won&rsquo;t prompt you to re-check this. If something genuinely changes, come back.
            </p>
          </Card>
        </div>
      )}
    </div>
  )
}

// ── Calm, deterministic processing (Screen 4) ────────────────
const PROCESSING_STEPS = [
  'Looking at your recent patterns…',
  'Comparing today\u2019s information with your previous observations…',
  'Looking for common patterns…',
]

function Processing({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0)
  const done = useRef(false)
  useEffect(() => {
    if (i < PROCESSING_STEPS.length) {
      const t = setTimeout(() => setI(i + 1), 1250)
      return () => clearTimeout(t)
    }
    if (!done.current) { done.current = true; const t = setTimeout(onDone, 500); return () => clearTimeout(t) }
  }, [i, onDone])

  return (
    <div className="stack gap-28" style={{ paddingTop: 70 }}>
      <div className="orb" style={{ width: 128, height: 128 }} />
      <div className="stack gap-14" style={{ padding: '0 8px' }}>
        {PROCESSING_STEPS.map((t, k) => (
          <div className="row gap-12" key={t} style={{ opacity: k <= i ? 1 : .25, transition: 'opacity .4s' }}>
            <span style={{ width: 16, flex: 'none', display: 'grid', placeItems: 'center' }}>
              {k < i
                ? <Icon.check width={14} height={14} style={{ color: 'var(--good)' }} />
                : <span className="dot" style={{ color: k === i ? 'var(--accent)' : 'var(--text-faint)' }} />}
            </span>
            <span className="small dim">{t}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Breathing / grounding exercises ──────────────────────────
const PHASES = [
  { label: 'Breathe in', secs: 4 },
  { label: 'Hold', secs: 7 },
  { label: 'Breathe out', secs: 8 },
]

export function BreathingExercise() {
  const nav = useNavigate()
  const [phase, setPhase] = useState(0)
  const [left, setLeft] = useState(PHASES[0].secs)
  const [cycles, setCycles] = useState(0)
  const [running, setRunning] = useState(true)

  useEffect(() => {
    if (!running) return
    const t = setInterval(() => {
      setLeft((l) => {
        if (l > 1) return l - 1
        setPhase((p) => {
          const n = (p + 1) % PHASES.length
          if (n === 0) setCycles((c) => c + 1)
          setLeft(PHASES[n].secs)
          return n
        })
        return PHASES[(phase + 1) % PHASES.length].secs
      })
    }, 1000)
    return () => clearInterval(t)
  }, [running, phase])

  const scale = phase === 0 ? 1.05 : phase === 1 ? 1.05 : 0.8

  return (
    <div className="screen">
      <NavBar title="Breathing" />
      <div className="stack gap-28 center" style={{ paddingTop: 40 }}>
        <div style={{
          width: 190, height: 190, borderRadius: '50%', margin: '0 auto',
          background: 'radial-gradient(circle at 40% 35%, color-mix(in srgb, var(--accent) 50%, transparent), transparent 72%)',
          border: '1px solid color-mix(in srgb, var(--accent) 40%, transparent)',
          display: 'grid', placeItems: 'center',
          transform: `scale(${scale})`,
          transition: `transform ${PHASES[phase].secs}s cubic-bezier(.4,0,.2,1)`,
        }}>
          <div className="stack gap-6">
            <div style={{ fontSize: 18, fontWeight: 620 }}>{PHASES[phase].label}</div>
            <div className="mono faint" style={{ fontSize: 26 }}>{left}</div>
          </div>
        </div>
        <div className="stack gap-6">
          <div className="small dim">{cycles} cycle{cycles === 1 ? '' : 's'} completed</div>
          <div className="tiny faint">Four in, seven hold, eight out</div>
        </div>
        <div className="stack gap-10" style={{ width: '100%' }}>
          <Button variant="ghost" onClick={() => setRunning((v) => !v)}>{running ? 'Pause' : 'Resume'}</Button>
          <Button variant="quiet" onClick={() => nav('/app/calm')}>Done</Button>
        </div>
      </div>
    </div>
  )
}

const GROUND_STEPS = [
  { n: 5, sense: 'things you can see', hint: 'Say them to yourself, slowly.' },
  { n: 4, sense: 'things you can feel', hint: 'The chair, your feet, the air.' },
  { n: 3, sense: 'things you can hear', hint: 'Near and far.' },
  { n: 2, sense: 'things you can smell', hint: 'Or two smells you like.' },
  { n: 1, sense: 'thing you can taste', hint: 'Or one thing you are glad about.' },
]

export function Grounding() {
  const nav = useNavigate()
  const [i, setI] = useState(0)
  const done = i >= GROUND_STEPS.length
  return (
    <div className="screen">
      <NavBar title="Grounding" />
      {!done ? (
        <div className="stack gap-24" style={{ paddingTop: 50 }}>
          <div className="center stack gap-14">
            <div className="bignum" style={{ color: 'var(--accent)' }}>{GROUND_STEPS[i].n}</div>
            <h2>{GROUND_STEPS[i].sense}</h2>
            <p className="dim small">{GROUND_STEPS[i].hint}</p>
          </div>
          <div className="steps mt-24">
            {GROUND_STEPS.map((_, k) => <span key={k} data-done={k <= i} />)}
          </div>
          <Button onClick={() => setI(i + 1)}>Next</Button>
        </div>
      ) : (
        <div className="stack gap-20 center" style={{ paddingTop: 70 }}>
          <Icon.check width={40} height={40} style={{ color: 'var(--good)', margin: '0 auto' }} />
          <h2>You&rsquo;re back in the room.</h2>
          <p className="dim small">That&rsquo;s enough for now.</p>
          <Button onClick={() => nav('/app/calm')}>Done</Button>
        </div>
      )}
    </div>
  )
}

// ── Anxiety-trigger patterns ─────────────────────────────────
export function WorryPatterns() {
  const s = useApp()
  const byHour = new Array(6).fill(0)
  s.health.symptoms.forEach((e) => { byHour[Math.floor(new Date(e.createdAt).getHours() / 4)]++ })
  const max = Math.max(1, ...byHour)
  const labels = ['00–04', '04–08', '08–12', '12–16', '16–20', '20–24']

  return (
    <div className="screen">
      <NavBar title="Your worry patterns" />
      <div className="stack gap-14">
        <Card className="card--quiet">
          <p className="small dim">
            Noticing when worry tends to arrive is often more useful than analysing each
            individual symptom.
          </p>
        </Card>

        <Card>
          <div className="strong small" style={{ marginBottom: 18 }}>When you check in</div>
          <div className="row gap-6" style={{ alignItems: 'flex-end', height: 100 }}>
            {byHour.map((v, k) => (
              <div className="grow stack gap-8" key={k} style={{ alignItems: 'center' }}>
                <div style={{ width: '100%', borderRadius: 5, height: `${(v / max) * 76 + 4}px`, background: v ? 'var(--accent)' : '#ffffff12', opacity: .85 }} />
                <span className="tiny faint" style={{ fontSize: 9.5 }}>{labels[k]}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <div className="eyebrow" style={{ marginBottom: 12 }}>What we notice</div>
          <div className="stack gap-10">
            {[
              'Check-ins cluster in the late evening',
              'Chest sensations are your most frequent entry',
              'Every previous check resolved without escalation',
            ].map((t) => (
              <div className="row gap-10" key={t}>
                <span className="dot" style={{ color: 'var(--accent)', marginTop: 6 }} />
                <span className="small dim">{t}</span>
              </div>
            ))}
          </div>
        </Card>

      </div>
    </div>
  )
}

// ── Warning signs reference ──────────────────────────────────
export function WarningSigns() {
  return (
    <div className="screen">
      <NavBar title="When to seek help" />
      <div className="stack gap-14">
        <Card className="card--quiet">
          <p className="small dim">
            Knowing these means you don&rsquo;t have to keep checking for them.
          </p>
        </Card>
        <Card>
          <div className="eyebrow" style={{ marginBottom: 12, color: 'var(--urgent)' }}>Seek emergency care</div>
          <div className="stack gap-10">
            {['Severe or crushing chest pain', 'Severe difficulty breathing',
              'Fainting or collapse', 'Sudden weakness, numbness or trouble speaking',
              'Swelling of lips, tongue or throat', 'Confusion or difficulty staying awake'].map((t) => (
              <div className="row gap-10" key={t}>
                <span className="dot" style={{ color: 'var(--urgent)', marginTop: 6 }} />
                <span className="small">{t}</span>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <div className="eyebrow" style={{ marginBottom: 12, color: 'var(--watch)' }}>Book an appointment</div>
          <div className="stack gap-10">
            {['Symptoms lasting more than two weeks', 'Something steadily getting worse',
              'A new symptom you have never had before', 'Anything that is affecting daily life'].map((t) => (
              <div className="row gap-10" key={t}>
                <span className="dot" style={{ color: 'var(--watch)', marginTop: 6 }} />
                <span className="small">{t}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  )
}

// ── Previous reassurance sessions ────────────────────────────
export function CalmSessions() {
  const s = useApp()
  return (
    <div className="screen">
      <NavBar title="Previous sessions" />
      <div className="stack gap-12">
        {s.health.symptoms.length === 0 && (
          <Card className="card--quiet center" style={{ padding: 30 }}>
            <p className="small dim">Nothing here yet — that&rsquo;s a good sign.</p>
          </Card>
        )}
        {s.health.symptoms.map((e) => (
          <Card key={e.entryId}>
            <div className="row between">
              <span className="strong small">{e.symptoms.join(' · ')}</span>
              <span className="tiny faint">{timeAgo(e.createdAt)}</span>
            </div>
            <div className="small dim mt-8">Intensity {e.intensity}/10</div>
            <div className="row gap-8 mt-12">
              <span className={`badge ${e.outcome === 'ESCALATED' ? 'badge--urgent' : 'badge--good'}`}>
                {e.outcome === 'ESCALATED' ? 'Escalated to urgent care' : 'Reassured'}
              </span>
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
