// ─────────────────────────────────────────────────────────────
// Review desk — the ONLY place a verification decision can be made.
//
// Why this screen exists:
//   Verification used to be decided on the applicant's own Profile, which
//   meant a trainee could promote themselves. §3 of the blueprint is
//   explicit that a medical role is concluded by the system, never
//   asserted by the account holder. This screen is the other half of
//   that: somebody who is not the applicant, making an audited decision.
//
// The gate is server-side. This component only decides what to DRAW.
// Membership of identity.admins is the sole grant, that table has no
// client write policy, and decide_review() re-checks the caller on every
// call (see migration 0005).
// ─────────────────────────────────────────────────────────────

import { useCallback, useEffect, useState } from 'react'
import { Button, Card, Icon, Sheet, FillIn } from '../components/ui'
import { NavBar } from '../components/shell'
import { StatusPill } from './Profile'
import {
  decideReview, reviewHistory, reviewQueue,
  type ReviewApplicant, type ReviewEvent, type ReviewOutcome,
} from '../lib/auth/admin'
import { audit } from '../lib/store'
import { useRealBackend } from '../lib/auth/provider'

const OPEN = ['PENDING', 'UNDER_REVIEW', 'INFO_REQUIRED']

export default function Admin() {
  const real = useRealBackend()
  const [rows, setRows] = useState<ReviewApplicant[] | null>(null)
  const [selected, setSelected] = useState<ReviewApplicant | null>(null)
  const [filter, setFilter] = useState<'OPEN' | 'ALL'>('OPEN')
  const [err, setErr] = useState('')

  const load = useCallback(() => {
    if (!real) { setRows([]); return }
    reviewQueue()
      .then(setRows)
      .catch((e) => { setErr(e instanceof Error ? e.message : String(e)); setRows([]) })
  }, [real])

  useEffect(load, [load])

  const shown = (rows ?? []).filter((r) => filter === 'ALL' || OPEN.includes(r.status))
  const openCount = (rows ?? []).filter((r) => OPEN.includes(r.status)).length

  return (
    <div className="screen stack gap-14">
      <NavBar title="Review desk" />

      {!real && (
        <Card className="card--quiet">
          <div className="small strong">Demo mode</div>
          <p className="tiny faint mt-8">
            The review desk reads live applications from Supabase. Sign in against
            the real backend to use it.
          </p>
        </Card>
      )}

      <Card className="card--accent">
        <div className="row between">
          <div>
            <div className="eyebrow">Awaiting a decision</div>
            <div className="bignum mt-8" style={{ fontSize: 40 }}>{openCount}</div>
          </div>
          <Icon.shield width={30} height={30} style={{ color: 'var(--accent)', opacity: .6 }} />
        </div>
      </Card>

      <div className="row gap-8">
        {(['OPEN', 'ALL'] as const).map((f) => (
          <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === 'OPEN' ? 'Needs review' : 'All applicants'}
          </button>
        ))}
      </div>

      {err && (
        <Card className="card--urgent">
          <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>
        </Card>
      )}

      {rows === null && <p className="small dim">Loading applications…</p>}

      {rows !== null && shown.length === 0 && (
        <Card className="card--quiet center" style={{ padding: 28 }}>
          <Icon.check width={26} height={26} style={{ color: 'var(--good)', margin: '0 auto' }} />
          <div className="small strong mt-12">
            {filter === 'OPEN' ? 'Nothing waiting' : 'No applicants yet'}
          </div>
          <p className="tiny faint mt-8">
            {filter === 'OPEN'
              ? 'Every submission has been decided.'
              : 'Medical sign-ups will appear here for review.'}
          </p>
        </Card>
      )}

      {shown.map((r) => (
        <Card key={r.userId} onClick={() => setSelected(r)}>
          <div className="row between" style={{ marginBottom: 10 }}>
            <div className="row gap-10" style={{ minWidth: 0 }}>
              <span className="listrow__icon"><Icon.profile width={17} height={17} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="strong small">{r.legalName || r.displayName || 'Unnamed applicant'}</div>
                <div className="tiny faint mt-4">
                  {(r.category ?? r.role).replace(/_/g, ' ').toLowerCase()}
                  {r.institution ? ` · ${r.institution}` : ''}
                </div>
              </div>
            </div>
            <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)', flex: 'none' }} />
          </div>
          <div className="row between">
            <StatusPill status={r.status} />
            <span className="tiny faint">
              {r.documentCount} document{r.documentCount === 1 ? '' : 's'}
            </span>
          </div>
        </Card>
      ))}

      <FillIn>
        <strong>To fill in:</strong> who staffs this desk, the turnaround time promised
        to applicants, and the contracted route into the HPCSA / SANC registers. Until
        that exists, every decision here is a human judgement on submitted documents.
      </FillIn>

      {selected && (
        <ApplicantSheet
          applicant={selected}
          onClose={() => setSelected(null)}
          onDecided={() => { setSelected(null); load() }}
        />
      )}
      <div style={{ height: 8 }} />
    </div>
  )
}

const OUTCOMES: { id: ReviewOutcome; label: string; variant?: 'danger' | 'ghost'; note: string }[] = [
  { id: 'UNDER_REVIEW', label: 'Begin review', variant: 'ghost', note: 'Opened for review' },
  { id: 'INFO_REQUIRED', label: 'Request more information', variant: 'ghost', note: 'Further information required' },
  { id: 'REJECTED', label: 'Reject', variant: 'danger', note: 'No matching registration found' },
]

function ApplicantSheet({ applicant, onClose, onDecided }: {
  applicant: ReviewApplicant
  onClose: () => void
  onDecided: () => void
}) {
  const [history, setHistory] = useState<ReviewEvent[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    reviewHistory(applicant.userId).then(setHistory).catch(() => setHistory([]))
  }, [applicant.userId])

  // A student is confirmed by their institution; a qualified professional by
  // their registry. Same button, honest label, different resulting status.
  const isStudent = applicant.category === 'MEDICAL_STUDENT' || applicant.role === 'MEDICAL_STUDENT'
  const approveTo: ReviewOutcome = isStudent ? 'INSTITUTION_VERIFIED' : 'PROFESSIONAL_VERIFIED'

  const decide = async (outcome: ReviewOutcome, fallbackNote: string) => {
    setBusy(true); setErr('')
    const r = await decideReview(applicant.userId, outcome, note.trim() || fallbackNote)
    setBusy(false)
    if (!r.ok) { setErr(r.error); return }
    audit('VERIFICATION_STATUS_CHANGED', 'SUCCESS', `${applicant.userId.slice(0, 8)} → ${outcome}`)
    onDecided()
  }

  return (
    <Sheet onClose={onClose} title="Application">
      <div className="stack gap-14">
        <div>
          <div className="strong" style={{ fontSize: 17 }}>{applicant.legalName || applicant.displayName}</div>
          <div className="tiny faint mt-4">Known in the app as {applicant.displayName || '—'}</div>
        </div>

        <Card className="stack gap-2">
          <Row label="Claimed role" value={(applicant.category ?? applicant.role).replace(/_/g, ' ').toLowerCase()} />
          <Row label="Institution" value={applicant.institution ?? 'Not provided'} />
          <Row label="Registry body" value={applicant.registryBody ?? 'Not provided'} />
          <Row label="Date of birth" value={applicant.dateOfBirth ?? 'Not provided'} />
          <Row label="Documents" value={String(applicant.documentCount)} />
          <Row label="Current status" value={<StatusPill status={applicant.status} />} />
        </Card>

        {applicant.documentCount === 0 && (
          <Card className="card--quiet">
            <div className="tiny" style={{ color: 'var(--watch)' }}>
              No documents were submitted. Request more information rather than
              approving on the strength of the form alone.
            </div>
          </Card>
        )}

        <div className="stack gap-8">
          <label className="tiny faint" htmlFor="review-note">Note (recorded against the decision)</label>
          <input id="review-note" className="input" value={note} maxLength={200}
            placeholder="e.g. Registration confirmed with SANC"
            onChange={(e) => { setErr(''); setNote(e.target.value) }} />
        </div>

        {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}

        <div className="stack gap-10">
          <Button disabled={busy} onClick={() => decide(approveTo, isStudent ? 'Enrolment confirmed' : 'Registration confirmed')}>
            {busy ? 'Recording…' : isStudent ? 'Confirm enrolment' : 'Verify registration'}
          </Button>
          {OUTCOMES.filter((o) => o.id !== applicant.status).map((o) => (
            <Button key={o.id} variant={o.variant} disabled={busy} onClick={() => decide(o.id, o.note)}>
              {o.label}
            </Button>
          ))}
          <Button variant="quiet" onClick={onClose}>Close</Button>
        </div>

        {history.length > 0 && (
          <>
            <div className="eyebrow mt-8">Decision history</div>
            <Card className="stack gap-10">
              {history.map((h, k) => (
                <div key={k} className="stack gap-2">
                  <div className="tiny">
                    <span className="faint">{(h.from ?? '—').replace(/_/g, ' ').toLowerCase()}</span>
                    {' → '}
                    <span className="strong">{h.to.replace(/_/g, ' ').toLowerCase()}</span>
                  </div>
                  {h.note && <div className="tiny faint">{h.note}</div>}
                  <div className="tiny faint">{h.at ? new Date(h.at).toLocaleString('en-ZA') : ''}</div>
                </div>
              ))}
            </Card>
          </>
        )}

        <p className="tiny faint">
          Decisions are recorded against your account and cannot be edited or deleted.
          A reviewer may not decide their own application.
        </p>
      </div>
    </Sheet>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="metric">
      <span className="small dim">{label}</span>
      <span className="small">{value}</span>
    </div>
  )
}
