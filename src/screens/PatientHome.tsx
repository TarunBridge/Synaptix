import { useNavigate } from 'react-router-dom'
import { Button, Card, Icon, timeAgo, greeting, FillIn } from '../components/ui'
import { useApp } from '../lib/app'
import { audit } from '../lib/store'
import type { Analyte, LabPanel } from '../lib/types'

export function outOfRange(a: Analyte): boolean {
  return a.value < a.refLow || a.value > a.refHigh
}

export function panelSummary(p: LabPanel) {
  const flagged = p.analytes.filter(outOfRange)
  return { total: p.analytes.length, inRange: p.analytes.length - flagged.length, flagged }
}

// ── Patient Home ─────────────────────────────────────────────
export default function PatientHome() {
  const nav = useNavigate()
  const s = useApp()
  const name = s.identity?.displayName ?? 'there'
  const latestLab = s.health.labs[0]
  const summary = latestLab ? panelSummary(latestLab) : null
  const anythingFlagged = (summary?.flagged.length ?? 0) > 0
  const lastBreathing = s.health.breathing[0]

  return (
    <div className="screen stack gap-14">
      <div style={{ paddingTop: 10 }}>
        <h1>{greeting()}, {name}</h1>
        <p className="dim small mt-4">Here&rsquo;s your health overview</p>
      </div>

      {/* Level 1 — reassurance */}
      <div className="hero">
        <div className="eyebrow" style={{ marginBottom: 14 }}>Health today</div>
        <div className="row gap-10" style={{ justifyContent: 'center', marginBottom: 10 }}>
          <span style={{ width: 30, height: 30, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--accent-soft)' }}>
            <Icon.check width={17} height={17} style={{ color: 'var(--accent)' }} />
          </span>
          <span style={{ fontSize: 19, fontWeight: 620 }}>Looking steady</span>
        </div>
        <p className="small dim" style={{ maxWidth: 250, margin: '0 auto' }}>
          {anythingFlagged
            ? 'Nothing needs urgent attention. A couple of results are worth a conversation.'
            : 'Nothing needs your attention right now'}
        </p>
      </div>

      {/* Level 2 — what changed */}
      <div className="eyebrow mt-8">Recent results</div>

      {latestLab && summary && (
        <Card onClick={() => { audit('LAB_RESULT_VIEW', 'SUCCESS', latestLab.panelId); nav(`/app/tests/labs/${latestLab.panelId}`) }}>
          <div className="row between" style={{ marginBottom: 10 }}>
            <div className="row gap-10">
              <span className="listrow__icon"><Icon.lab width={17} height={17} /></span>
              <div>
                <div className="strong" style={{ fontSize: 15 }}>{latestLab.name}</div>
                <div className="tiny faint">Reviewed · {timeAgo(latestLab.reviewedAt ?? latestLab.collectedAt)}</div>
              </div>
            </div>
            <Icon.chev width={17} height={17} style={{ color: 'var(--text-faint)' }} />
          </div>
          {/* Interpretive, never a performance score */}
          <div className="stack gap-6">
            <div className="small strong" style={{ color: 'var(--calm)' }}>Looking steady</div>
            <div className="small dim">
              {summary.total} results reviewed · {summary.inRange} within expected range
              {summary.flagged.length > 0 && (
                <> · {summary.flagged.length} worth discussing with your healthcare professional</>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Contextual, non-alarming entry to the Neutralizer */}
      <Card className="card--quiet mt-8">
        <div className="strong" style={{ fontSize: 15 }}>Feeling worried about a symptom?</div>
        <p className="small dim mt-8">Let&rsquo;s look at what your recent patterns suggest.</p>
        <div className="mt-16">
          <Button variant="ghost" onClick={() => nav('/app/calm/check')}>Check it calmly</Button>
        </div>
      </Card>

      {/* Health tools — the patient equivalent of the exercise catalogue.
          These already exist as screens; they were simply unreachable from
          Home, which left the tab looking emptier than the app really is. */}
      <div className="eyebrow mt-8">Health tools</div>
      <Card style={{ padding: '2px 16px' }}>
        {[
          { icon: 'lung' as const, label: 'Breathing check', note: lastBreathing
              ? `Last ${timeAgo(lastBreathing.recordedAt)} · ${lastBreathing.breathsPerMin} breaths/min`
              : 'Record a 30-second pattern', to: '/app/tests/breathing' },
          { icon: 'trend' as const, label: 'Trends', note: 'How your results move over time', to: '/app/tests/trends' },
          { icon: 'lab' as const, label: 'All results', note: `${s.health.labs.length} panel${s.health.labs.length === 1 ? '' : 's'} on file`, to: '/app/tests/labs' },
          { icon: 'spark' as const, label: 'Learn', note: 'Plain-language explanations', to: '/app/tests/learn' },
        ].map((r, i, arr) => {
          const I = Icon[r.icon]
          return (
            <button key={r.label} className="listrow"
              style={i === arr.length - 1 ? { borderBottom: 0 } : undefined}
              onClick={() => nav(r.to)}>
              <span className="listrow__icon"><I width={17} height={17} /></span>
              <span className="grow stack gap-2" style={{ minWidth: 0 }}>
                <span className="small strong">{r.label}</span>
                <span className="tiny faint">{r.note}</span>
              </span>
              <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)', flex: 'none' }} />
            </button>
          )
        })}
      </Card>

      {/* Level 4 — history */}
      <div className="eyebrow mt-8">Recent activity</div>
      <Card className="list" style={{ padding: '4px 16px' }}>
        {[
          ...s.health.breathing.slice(0, 2).map((b) => ({ t: 'Breathing check', at: b.recordedAt, icon: 'lung' as const })),
          ...s.health.symptoms.slice(0, 2).map((x) => ({ t: 'Symptom check-in', at: x.createdAt, icon: 'calm' as const })),
          ...(latestLab ? [{ t: `${latestLab.name} added`, at: latestLab.collectedAt, icon: 'lab' as const }] : []),
        ].sort((a, b) => b.at - a.at).slice(0, 4).map((r, k) => {
          const I = Icon[r.icon]
          return (
            <div className="listrow listrow--static" key={k}>
              <span className="listrow__icon" style={{ width: 30, height: 30, borderRadius: 9 }}><I width={14} height={14} /></span>
              <span className="grow small">{r.t}</span>
              <span className="tiny faint">{timeAgo(r.at)}</span>
            </div>
          )
        })}
      </Card>

      <FillIn>
        <strong>To fill in:</strong> real lab-result ingestion (HL7/FHIR feed or lab
        partner API), and the clinically approved wording for each interpretive band.
      </FillIn>
      <div style={{ height: 8 }} />
    </div>
  )
}
