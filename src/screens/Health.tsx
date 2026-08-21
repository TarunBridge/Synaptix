import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Bar, Button, Card, Icon, timeAgo, fmtDate, FillIn } from '../components/ui'
import { NavBar } from '../components/shell'
import { experienceOf, useApp } from '../lib/app'
import { audit } from '../lib/store'
import { outOfRange, panelSummary } from './PatientHome'
import type { Analyte } from '../lib/types'

// ── Tests tab ────────────────────────────────────────────────
// Test results are the whole point of this tab, so labs lead and the
// supporting material sits beneath them.
export default function Tests() {
  const nav = useNavigate()
  const s = useApp()
  const flaggedCount = s.health.labs.reduce((n, p) => n + panelSummary(p).flagged.length, 0)
  const isPatient = experienceOf(s) === 'PATIENT'

  const sections: { icon: keyof typeof Icon; title: string; sub: string; to: string; badge?: string }[] = [
    { icon: 'lab', title: 'Lab results', sub: `${s.health.labs.length} panels · ${flaggedCount} worth discussing`, to: '/app/tests/labs' },
    // Breathing lives under Train for medical trainees, who have that tab.
    // Patients have no Train tab, so for them it belongs here with their
    // other measurements rather than being unreachable from the nav.
    ...(isPatient
      ? [{
          icon: 'lung' as const,
          title: 'Breathing',
          sub: `${s.health.breathing.length} recordings · last ${s.health.breathing[0] ? timeAgo(s.health.breathing[0].recordedAt) : '—'}`,
          to: '/app/tests/breathing',
        }]
      : []),
    { icon: 'trend', title: 'Result trends', sub: 'How things have moved over time', to: '/app/tests/trends' },
    { icon: 'history', title: 'Previous analyses', sub: `${s.health.symptoms.length} check-ins reviewed`, to: '/app/tests/analyses' },
    { icon: 'bell', title: 'Recommended monitoring', sub: 'What to keep an eye on', to: '/app/tests/monitoring' },
    {
      icon: 'info',
      title: 'Understanding your results',
      sub: isPatient
        ? 'What the levels and numbers actually mean'
        : 'Plain-language explanations to share with patients',
      to: '/app/tests/learn',
    },
  ]

  return (
    <div className="screen stack gap-14">
      <div style={{ paddingTop: 10 }}>
        <h1>Tests</h1>
        <p className="dim small mt-4">Your results, explained — not diagnosed.</p>
      </div>

      <Card className="card--accent">
        <div className="eyebrow" style={{ marginBottom: 10 }}>Overall picture</div>
        <div className="strong" style={{ fontSize: 17 }}>Looking steady</div>
        <p className="small dim mt-8">
          Your recent measurements sit close to your own usual ranges.
        </p>
      </Card>

      <Card style={{ padding: '2px 16px' }}>
        {sections.map((x) => {
          const I = Icon[x.icon]
          return (
            <button className="listrow" key={x.title} onClick={() => nav(x.to)}>
              <span className="listrow__icon"><I width={17} height={17} /></span>
              <span className="grow stack gap-2">
                <span className="small strong">{x.title}</span>
                <span className="tiny faint">{x.sub}</span>
              </span>
              <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)' }} />
            </button>
          )
        })}
      </Card>

      <Card className="card--quiet">
        <p className="tiny faint">
          Synaptix explains what your measurements mean in context. It does not diagnose
          conditions, and it does not replace your healthcare professional.
        </p>
      </Card>
      <div style={{ height: 8 }} />
    </div>
  )
}

// ── Lab list ─────────────────────────────────────────────────
export function LabList() {
  const nav = useNavigate()
  const s = useApp()
  return (
    <div className="screen">
      <NavBar title="Lab results" />
      <div className="stack gap-12">
        {s.health.labs.map((p) => {
          const sum = panelSummary(p)
          return (
            <Card key={p.panelId} onClick={() => { audit('LAB_RESULT_VIEW', 'SUCCESS', p.panelId); nav(`/app/tests/labs/${p.panelId}`) }}>
              <div className="row between">
                <div className="strong">{p.name}</div>
                <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)' }} />
              </div>
              <div className="tiny faint mt-4">Collected {fmtDate(p.collectedAt)}</div>
              <div className="small dim mt-12">
                {sum.total} results reviewed · {sum.inRange} within expected range
              </div>
              {sum.flagged.length > 0 && (
                <div className="small mt-4" style={{ color: 'var(--watch)' }}>
                  {sum.flagged.length} worth discussing with your healthcare professional
                </div>
              )}
            </Card>
          )
        })}
        <FillIn><strong>To fill in:</strong> lab partner integration and the reference
        ranges appropriate to each assay, age band and sex.</FillIn>
      </div>
    </div>
  )
}

// ── Lab detail ───────────────────────────────────────────────
export function LabDetail() {
  const { panelId } = useParams()
  const s = useApp()
  const [showNumbers, setShowNumbers] = useState(false)
  const panel = s.health.labs.find((p) => p.panelId === panelId)
  if (!panel) return <div className="screen"><NavBar title="Not found" /></div>
  const sum = panelSummary(panel)

  return (
    <div className="screen">
      <NavBar title={panel.name} />
      <div className="stack gap-14">
        <Card className="card--accent">
          <div className="strong" style={{ fontSize: 17 }}>Looking steady</div>
          <div className="small dim mt-8">
            {sum.total} results reviewed<br />
            {sum.inRange} within expected range
            {sum.flagged.length > 0 && <><br />{sum.flagged.length} worth discussing with your healthcare professional</>}
          </div>
        </Card>

        {sum.flagged.length > 0 && (
          <>
            <div className="eyebrow">Worth discussing</div>
            {sum.flagged.map((a) => (
              <Card key={a.name}>
                <div className="strong small">{a.name}</div>
                <p className="small dim mt-8">{a.note ?? 'Slightly outside the usual range. Common, and worth raising at your next appointment.'}</p>
                {showNumbers && <AnalyteBar a={a} />}
              </Card>
            ))}
          </>
        )}

        <div className="eyebrow mt-8">Everything else</div>
        <Card className="stack gap-2">
          {panel.analytes.filter((a) => !outOfRange(a)).map((a) => (
            <div className="metric" key={a.name}>
              <span className="small dim">{a.name}</span>
              <span className="badge badge--good">In range</span>
            </div>
          ))}
        </Card>

        {/* Numbers live one level deeper, on purpose */}
        <Button variant="ghost" onClick={() => setShowNumbers((v) => !v)}>
          {showNumbers ? 'Hide the numbers' : 'Show the numbers'}
        </Button>

        {showNumbers && (
          <Card className="stack gap-14">
            {panel.analytes.map((a) => <AnalyteBar key={a.name} a={a} />)}
          </Card>
        )}

        <Card className="card--quiet">
          <p className="tiny faint">
            Ranges describe what is typical for most people. A result outside a range is
            common and often has an everyday explanation.
          </p>
        </Card>

        <LearnLink />
      </div>
    </div>
  )
}

/**
 * Entry point to the explainer articles, placed wherever numbers are on screen.
 * Reaching it only from the Tests index meant the question — what does this
 * number mean? — arose in one place and was answered in another.
 */
export function LearnLink() {
  const nav = useNavigate()
  return (
    <Card onClick={() => nav('/app/tests/learn')}>
      <div className="row between">
        <div className="row gap-12">
          <span className="listrow__icon"><Icon.info width={17} height={17} /></span>
          <div>
            <div className="strong small">What do these numbers mean?</div>
            <div className="tiny faint mt-4">Reference ranges, trends and why one result rarely tells the story</div>
          </div>
        </div>
        <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)', flex: 'none' }} />
      </div>
    </Card>
  )
}

function AnalyteBar({ a }: { a: Analyte }) {
  const span = a.refHigh - a.refLow || 1
  const pos = Math.max(0, Math.min(1, (a.value - a.refLow) / span))
  const bad = outOfRange(a)
  return (
    <div className="stack gap-6">
      <div className="row between">
        <span className="small">{a.name}</span>
        <span className="mono small strong" style={{ color: bad ? 'var(--watch)' : 'var(--text)' }}>
          {a.value} <span className="faint tiny">{a.unit}</span>
        </span>
      </div>
      <div className="analyte">
        <Bar value={1} tone={bad ? 'watch' : 'calm'} />
        <span
          className="analyte__marker"
          data-flagged={bad}
          style={{ left: `${pos * 100}%` }}
          aria-hidden
        />
      </div>
      <div className="row between"><span className="tiny faint mono">{a.refLow}</span><span className="tiny faint">usual range</span><span className="tiny faint mono">{a.refHigh}</span></div>
    </div>
  )
}

// ── Breathing ────────────────────────────────────────────────
export function Breathing() {
  const s = useApp()
  const nav = useNavigate()
  return (
    <div className="screen">
      <NavBar title="Breathing" />
      <div className="stack gap-14">
        <Card className="card--accent center" style={{ padding: 24 }}>
          <div className="eyebrow">Latest recording</div>
          <div className="midnum mt-12">{s.health.breathing[0]?.breathsPerMin ?? '—'}</div>
          <div className="tiny faint">breaths per minute</div>
          <div className="small strong mt-16" style={{ color: 'var(--calm)' }}>{s.health.breathing[0]?.patternLabel}</div>
        </Card>

        <Button onClick={() => nav('/app/calm/breathe')}>Record a new check</Button>

        <div className="eyebrow mt-8">History</div>
        <Card style={{ padding: '2px 16px' }}>
          {s.health.breathing.map((b) => (
            <div className="listrow listrow--static" key={b.recordId}>
              <span className="listrow__icon" style={{ width: 30, height: 30, borderRadius: 9 }}><Icon.lung width={14} height={14} /></span>
              <span className="grow stack gap-2">
                <span className="small">{b.patternLabel}</span>
                <span className="tiny faint">{timeAgo(b.recordedAt)} · {b.durationSec}s</span>
              </span>
              <span className="mono small dim">{b.breathsPerMin}/min</span>
            </div>
          ))}
        </Card>

        <FillIn>
          <strong>To fill in:</strong> the respiratory analysis model, microphone
          permission copy, whether raw audio is retained or only derived features, and
          the regulatory classification of this feature.
        </FillIn>
      </div>
    </div>
  )
}

// ── Trends ───────────────────────────────────────────────────
export function Trends() {
  const s = useApp()
  const series = useMemo(() => [...s.health.breathing].reverse(), [s.health.breathing])
  const max = Math.max(...series.map((b) => b.breathsPerMin), 20)
  return (
    <div className="screen">
      <NavBar title="Health trends" />
      <div className="stack gap-14">
        <Card className="card--quiet">
          <p className="small dim">
            Trends show direction over time. A single reading rarely means much on its own.
          </p>
        </Card>

        <Card>
          <div className="row between" style={{ marginBottom: 18 }}>
            <div className="strong small">Breathing rate</div>
            <span className="badge badge--good">Stable</span>
          </div>
          <div className="row gap-8" style={{ alignItems: 'flex-end', height: 110 }}>
            {series.map((b) => (
              <div className="grow stack gap-8" key={b.recordId} style={{ alignItems: 'center' }}>
                <div style={{
                  width: '100%', maxWidth: 34, borderRadius: 6,
                  height: `${(b.breathsPerMin / max) * 88}px`,
                  background: 'linear-gradient(180deg, var(--accent), transparent)',
                  opacity: .85,
                }} />
                <span className="tiny faint">{new Date(b.recordedAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <div className="strong small" style={{ marginBottom: 12 }}>What this looks like</div>
          <p className="small dim">
            Your breathing rate has stayed within a narrow band across the last month, with
            one slightly irregular recording nine days ago that returned to your usual pattern.
          </p>
        </Card>

        <LearnLink />

        <FillIn>
          <strong>To fill in:</strong> which measurements Synaptix will trend at launch, the
          minimum number of data points before a trend is shown, and the copy rules that
          stop a trend line from reading as a warning.
        </FillIn>
      </div>
    </div>
  )
}

// ── Previous analyses ────────────────────────────────────────
export function PreviousAnalyses() {
  const s = useApp()
  return (
    <div className="screen">
      <NavBar title="Previous analyses" />
      <div className="stack gap-12">
        {s.health.symptoms.length === 0 && (
          <Card className="card--quiet center" style={{ padding: 30 }}>
            <p className="small dim">No check-ins yet.</p>
          </Card>
        )}
        {s.health.symptoms.map((e) => (
          <Card key={e.entryId}>
            <div className="row between">
              <div className="strong small">{e.symptoms.join(' · ')}</div>
              <span className="tiny faint">{timeAgo(e.createdAt)}</span>
            </div>
            <div className="small dim mt-8">
              Intensity {e.intensity}/10 · {e.onset.replace(/_/g, ' ').toLowerCase()}
            </div>
            <div className="row gap-8 mt-12 wrap">
              <span className={`badge ${e.safetyGate.severity === 'URGENT' ? 'badge--urgent' : e.safetyGate.severity === 'MONITOR' ? 'badge--watch' : 'badge--good'}`}>
                {e.safetyGate.severity === 'NONE' ? 'No safety signal' : e.safetyGate.severity.toLowerCase()}
              </span>
              {e.resolvedWithoutEscalation && <span className="badge badge--good">Resolved</span>}
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}

// ── Recommended monitoring ───────────────────────────────────
export function Monitoring() {
  return (
    <div className="screen">
      <NavBar title="Recommended monitoring" />
      <div className="stack gap-12">
        <Card className="card--quiet">
          <p className="small dim">A short, finite list. Monitoring should have an end point.</p>
        </Card>
        {[
          { t: 'Repeat vitamin D in 3 months', b: 'Suggested at your last review', when: 'Nov 2026' },
          { t: 'Ferritin recheck', b: 'Discuss timing with your healthcare professional', when: 'To confirm' },
          { t: 'Breathing check weekly', b: 'Two more weeks, then we will stop prompting', when: '2 weeks left' },
        ].map((x) => (
          <Card key={x.t}>
            <div className="row between">
              <div className="strong small">{x.t}</div>
              <span className="badge">{x.when}</span>
            </div>
            <div className="tiny faint mt-8">{x.b}</div>
          </Card>
        ))}
        <FillIn>
          <strong>To fill in:</strong> who authors monitoring recommendations — the app,
          the user, or their clinician — and the governance around that.
        </FillIn>
      </div>
    </div>
  )
}

// ── Educational explanations ─────────────────────────────────
export function Learn() {
  const [open, setOpen] = useState<string | null>(null)
  const items = [
    { t: 'What a reference range actually is', b: 'A reference range covers the middle 95% of results from a healthy population. By definition, about 1 in 20 healthy people fall outside it. Being outside a range is common and is not the same as being unwell.' },
    { t: 'Why one result rarely tells the story', b: 'Single measurements move with hydration, time of day, recent food, exercise and stress. Clinicians look at direction over time, and at the whole picture together.' },
    { t: 'What "worth discussing" means here', b: 'It means exactly that — a useful thing to raise at your next appointment. It is not a warning, and it does not imply anything has been found.' },
    { t: 'Why Synaptix does not give you a diagnosis', b: 'Diagnosis requires examination, history and clinical judgement. Synaptix helps you understand information and notice patterns, so your conversation with a professional starts further along.' },
  ]
  return (
    <div className="screen">
      <NavBar title="Understanding results" />
      <div className="stack gap-10">
        {items.map((x) => (
          <Card key={x.t} onClick={() => setOpen(open === x.t ? null : x.t)}>
            <div className="row between">
              <div className="strong small grow" style={{ paddingRight: 12 }}>{x.t}</div>
              <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)', transform: open === x.t ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} />
            </div>
            {open === x.t && <p className="small dim mt-12">{x.b}</p>}
          </Card>
        ))}
        <FillIn>
          <strong>To fill in:</strong> clinical review and sign-off of every educational
          article, plus a review date on each one.
        </FillIn>
      </div>
    </div>
  )
}
