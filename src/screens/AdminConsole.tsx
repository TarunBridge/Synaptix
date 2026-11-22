// ─────────────────────────────────────────────────────────────
// Admin console - a separate surface, reached from the login screen.
//
// WHY IT IS NOT A TAB
//   The review desk started life as a fifth tab inside the medical
//   experience. That was wrong on two counts: it implied a trainee and a
//   reviewer are the same kind of user, and it put staff tooling in front
//   of people who will never need it. A reviewer is not a trainee with
//   extra buttons; it is a different job, so it gets its own door.
//
// WHAT THE SIGN-IN ACTUALLY PROVES
//   Nothing on its own. It is the ordinary Supabase password flow, and
//   then a server-side check of identity.admins. There is no separate
//   "admin password" - that would be a shared secret, which is worse than
//   no gate at all. An account either is on the desk or it is not, and
//   the database decides. Someone who signs in here without desk
//   membership is told so and sent back.
// ─────────────────────────────────────────────────────────────

import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Field, PasswordInput, Icon, Sheet } from '../components/ui'
import { Wordmark } from './Splash'
import { StatusPill } from './Profile'
import {
  applicantDocuments, bulkDecide, decideReview, deskStats, isAdmin,
  openCredential, reviewHistory, reviewQueue, runTriage,
  type CredentialDoc, type DeskStats, type ReviewApplicant, type ReviewEvent,
  type ReviewOutcome,
} from '../lib/auth/admin'
import { signInTotp, signInWithPassword, signOut } from '../lib/auth/supabaseAuth'
import { useRealBackend } from '../lib/auth/provider'
import { audit } from '../lib/store'
import { useAction } from '../lib/useAction'
import { logout, mfaRequired } from '../lib/app'

type Tab = 'overview' | 'queue' | 'decided'

export default function AdminConsole() {
  const nav = useNavigate()
  const real = useRealBackend()
  const [authed, setAuthed] = useState<boolean | null>(null)

  // Probe once: an existing session may already belong to a reviewer.
  useEffect(() => {
    if (!real) { setAuthed(false); return }
    isAdmin().then(setAuthed).catch(() => setAuthed(false))
  }, [real])

  if (authed === null) {
    return (
      <Screen>
        <p className="small dim center" style={{ paddingTop: 80 }}>Checking access...</p>
      </Screen>
    )
  }

  if (!authed) return <AdminGate real={real} onIn={() => setAuthed(true)} onBack={() => nav('/login')} />

  return <Desk onExit={async () => { await logout(); nav('/login', { replace: true }) }} />
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="stage">
      {/*
        * data-experience is what defines --accent and friends (see the
        * [data-experience='...'] blocks in styles.css). The console renders
        * outside PhoneShell, which is where the rest of the app picks that
        * attribute up, so every accent token was undefined here: the primary
        * decision button resolved `background: var(--accent)` to nothing and
        * rendered as bare text, while Reject looked correct only because
        * --urgent is defined at :root. Declaring the trainee palette gives
        * the desk the same clinical blue as the rest of the app, in light
        * and dark, with no separate set of colours to maintain.
        */}
      <div className="phone phone--admin" data-experience="MEDICAL_TRAINEE">
        {/* Reserves the OS status-bar height. The console renders outside
            PhoneShell, which is what normally does this, so without it the
            header sat directly under the clock and signal icons. */}
        <div className="admin-statusbar" />
        <div className="viewport">
          <div className="screen">{children}</div>
        </div>
      </div>
    </div>
  )
}

// ── Sign-in ──────────────────────────────────────────────────
function AdminGate({ real, onIn, onBack }: {
  real: boolean; onIn: () => void; onBack: () => void
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [needsTotp, setNeedsTotp] = useState(false)
  const [totp, setTotp] = useState('')
  const { busy, run } = useAction()

  /** Second factor, then the same desk-membership check as the password path. */
  const submitTotp = (code: string) => run(async () => {
    if (code.length !== 6) return
    setErr('')
    const v = await signInTotp(code)
    if (!v.ok) {
      setErr(v.error); setTotp('')
      audit('MFA_FAILURE', 'FAILURE', 'admin console')
      return
    }
    const ok = await isAdmin()
    if (!ok) {
      await signOut()
      setNeedsTotp(false)
      setErr('That account is not on the review desk.')
      return
    }
    audit('MFA_SUCCESS', 'SUCCESS', 'admin console')
    onIn()
  })

  const submit = () => run(async () => {
    setErr('')
    const r = await signInWithPassword(email, password)
    if (!r.ok) { setErr(r.error); return }

    // A reviewer who has enrolled an authenticator must use it. Skipping
    // this on the staff door would make the console the weakest way in -
    // exactly the account worth attacking, since it can verify others.
    if (await mfaRequired()) {
      setNeedsTotp(true)
      return
    }

    // Authentication is not authorisation. Signing in proves who you are;
    // identity.admins decides whether you may review.
    const ok = await isAdmin()
    if (!ok) {
      await signOut()
      audit('STEP_UP_REQUIRED', 'FAILURE', 'admin console: not on the review desk')
      setErr('That account is not on the review desk.')
      return
    }
    audit('LOGIN_SUCCESS', 'SUCCESS', 'admin console')
    onIn()
  })

  return (
    <Screen>
      <div className="stack gap-20" style={{ paddingTop: 40 }}>
        <Wordmark tagline={false} />
        <div className="center">
          <span className="badge badge--accent">Staff</span>
          <h1 className="mt-12" style={{ color: 'var(--accent-strong)' }}>Review desk</h1>
          <p className="dim small mt-8">Verification administration</p>
        </div>

        {!real && (
          <Card className="card--quiet">
            <div className="tiny" style={{ color: 'var(--watch)' }}>
              The console needs the live backend. This build is in demo mode.
            </div>
          </Card>
        )}

        {needsTotp ? (
          <>
            <div className="stack gap-8">
              <label className="tiny faint" htmlFor="admin-totp">
                6-digit code from your authenticator app
              </label>
              <input id="admin-totp" className="input mono" inputMode="numeric" autoFocus
                autoComplete="one-time-code" maxLength={12} placeholder="000000" value={totp}
                style={{ letterSpacing: 6, textAlign: 'center', fontSize: 20 }}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, 6)
                  setErr(''); setTotp(v)
                  if (v.length === 6) void submitTotp(v)
                }}
                onKeyDown={(e) => e.key === 'Enter' && submitTotp(totp)} />
            </div>
            {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}
            <Button disabled={totp.length !== 6 || busy} onClick={() => submitTotp(totp)}>
              {busy ? 'Verifying...' : 'Verify'}
            </Button>
            <Button variant="quiet" onClick={async () => {
              await signOut().catch(() => {})
              setNeedsTotp(false); setTotp(''); setErr('')
            }}>Back</Button>
          </>
        ) : (
        <>
        <Field label="Work email">
          <input className="input" type="email" autoCapitalize="off" value={email}
            onChange={(e) => { setErr(''); setEmail(e.target.value) }} />
        </Field>
        <Field label="Password">
          <PasswordInput value={password}
            onChange={(v) => { setErr(''); setPassword(v) }}
            autoComplete="current-password" onEnter={submit} />
        </Field>

        {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}

        <Button disabled={!email || !password || busy || !real} onClick={submit}>
          {busy ? 'Checking...' : 'Sign in'}
        </Button>
        <Button variant="quiet" onClick={onBack}>Back to the app</Button>
        </>
        )}

        <p className="tiny faint center">
          There is no separate admin password. Access is granted per account by
          a Synaptix administrator and checked on the server.
        </p>
      </div>
    </Screen>
  )
}

// ── The desk ─────────────────────────────────────────────────
function Desk({ onExit }: { onExit: () => void }) {
  const [tab, setTab] = useState<Tab>('overview')
  const [rows, setRows] = useState<ReviewApplicant[] | null>(null)
  const [stats, setStats] = useState<DeskStats | null>(null)
  const [selected, setSelected] = useState<ReviewApplicant | null>(null)
  const { busy, run } = useAction()
  const [toast, setToast] = useState('')
  const [err, setErr] = useState('')

  /*
   * Load, and say so when it fails.
   *
   * This used to be `.catch(() => setRows([]))`, which turned any backend
   * refusal into an empty desk. identity.review_queue is security_invoker
   * and joins identity.triage, and that table never received a grant for
   * authenticated (0001's blanket grant ran before 0006 created it), so
   * every read raised "permission denied for table triage" and the console
   * showed "nothing waiting" beside a pending count of 1. Fixed in
   * migration 0009 - but a swallowed error should never have been able to
   * present itself as an empty queue in the first place.
   */
  const load = useCallback(() => {
    reviewQueue()
      .then((r) => { setRows(r); setErr('') })
      .catch((e: unknown) => {
        setRows([])
        setErr(`Could not load the queue: ${e instanceof Error ? e.message : String(e)}`)
      })
    deskStats().then(setStats).catch(() => setStats(null))
  }, [])
  useEffect(load, [load])

  const OPEN = ['PENDING', 'UNDER_REVIEW', 'INFO_REQUIRED']
  const open = (rows ?? []).filter((r) => OPEN.includes(r.status))
  const decided = (rows ?? []).filter((r) => !OPEN.includes(r.status))

  const triage = () => run(async () => {
    setErr(''); setToast('')
    const r = await runTriage()
    if (!r.ok) { setErr(r.error); return }
    setToast(
      `${r.result.processed} scored - ${r.result.autoRejected} rejected, ` +
      `${r.result.needsInfo} sent back for information, ${r.result.flagged} for you`,
    )
    load()
  })

  return (
    <Screen>
      <div className="row between admin-header">
        <div>
          <div className="eyebrow">Synaptix</div>
          <div className="strong" style={{ fontSize: 17, color: 'var(--text)' }}>Review desk</div>
        </div>
        <Button size="sm" variant="ghost" onClick={onExit}>Sign out</Button>
      </div>

      <div className="row gap-8" style={{ marginBottom: 14 }}>
        {(['overview', 'queue', 'decided'] as Tab[]).map((t) => (
          <button key={t} className="chip" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t === 'overview' ? 'Overview' : t === 'queue' ? `Queue (${open.length})` : 'Decided'}
          </button>
        ))}
      </div>

      {err && <Card className="card--urgent"><div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div></Card>}
      {toast && <Card className="card--quiet"><div className="tiny">{toast}</div></Card>}

      {tab === 'overview' && (
        <Overview stats={stats} open={open} busy={busy} onTriage={triage} />
      )}

      {tab === 'queue' && (
        <QueueList rows={open} empty="Nothing waiting. Every submission has been decided."
          onPick={setSelected} />
      )}

      {tab === 'decided' && (
        <QueueList rows={decided} empty="No decisions recorded yet." onPick={setSelected} />
      )}

      {selected && (
        <ApplicantSheet applicant={selected} onClose={() => setSelected(null)}
          onDecided={() => { setSelected(null); load() }} />
      )}
      <div style={{ height: 12 }} />
    </Screen>
  )
}

function Overview({ stats, open, busy, onTriage }: {
  stats: DeskStats | null; open: ReviewApplicant[]; busy: boolean; onTriage: () => void
}) {
  const untriaged = open.filter((r) => r.triageBand === null).length
  return (
    <div className="stack gap-14">
      <Card className="card--accent">
        <div className="row between">
          <div>
            <div className="eyebrow">Awaiting a decision</div>
            <div className="bignum mt-8" style={{ fontSize: 40 }}>{open.length}</div>
          </div>
          <Icon.shield width={30} height={30} style={{ color: 'var(--accent)', opacity: .6 }} />
        </div>
        {stats && stats.awaitingLongest > 0 && (
          <div className="tiny faint mt-12">
            Oldest has waited {stats.awaitingLongest} day{stats.awaitingLongest === 1 ? '' : 's'}
          </div>
        )}
      </Card>

      <Card className="stack gap-14">
        <div>
          <div className="strong small">Automated triage</div>
          <p className="tiny faint mt-4">
            Scores every open application against the institution list, registry
            match, documents supplied and duplicate registration numbers. Clears
            the obviously incomplete so the desk can spend its time on the rest.
          </p>
        </div>
        <Button size="wide" disabled={busy} onClick={onTriage}>
          {busy ? 'Scoring...' : untriaged > 0 ? `Run triage on ${open.length}` : 'Re-run triage'}
        </Button>
        <p className="tiny faint">
          Triage can reject and request information. It can never verify anyone -
          granting a professional role stays a human decision with a name against it.
        </p>
      </Card>

      {stats && (
        <>
          <div className="eyebrow mt-8">Applications</div>
          <Card className="stack gap-2">
            <Stat label="Pending" value={stats.pending} />
            <Stat label="Under review" value={stats.underReview} />
            <Stat label="Information requested" value={stats.infoRequired} />
            <Stat label="Verified" value={stats.verified} tone="good" />
            <Stat label="Rejected" value={stats.rejected} />
          </Card>

          <div className="eyebrow mt-8">Platform</div>
          <Card className="stack gap-2">
            <Stat label="Total accounts" value={stats.totalUsers} />
            <Stat label="Medical" value={stats.medical} />
            <Stat label="Patients" value={stats.patients} />
            <Stat label="Decisions this week" value={stats.decided7d} />
          </Card>
        </>
      )}

    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'good' }) {
  return (
    <div className="metric">
      <span className="small dim">{label}</span>
      <span className="small strong" style={tone === 'good' ? { color: 'var(--good)' } : undefined}>
        {value}
      </span>
    </div>
  )
}

const BAND_TONE: Record<string, string> = {
  AUTO_REJECT: 'var(--urgent)',
  NEEDS_INFO: 'var(--watch)',
  REVIEW: 'var(--text-faint)',
  FAST_TRACK: 'var(--good)',
}

function QueueList({ rows, empty, onPick }: {
  rows: ReviewApplicant[]; empty: string; onPick: (r: ReviewApplicant) => void
}) {
  if (rows.length === 0) {
    return (
      <Card className="card--quiet center" style={{ padding: 28 }}>
        <Icon.check width={26} height={26} style={{ color: 'var(--good)', margin: '0 auto' }} />
        <p className="tiny faint mt-12">{empty}</p>
      </Card>
    )
  }
  return (
    <div className="stack gap-12">
      {rows.map((r) => (
        <Card key={r.userId} onClick={() => onPick(r)}>
          <div className="row between" style={{ marginBottom: 10, gap: 10 }}>
            <div className="row gap-10" style={{ minWidth: 0 }}>
              <span className="listrow__icon"><Icon.profile width={17} height={17} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="strong small">{r.legalName || r.displayName || 'Unnamed'}</div>
                <div className="tiny faint mt-4">
                  {(r.category ?? r.role).replace(/_/g, ' ').toLowerCase()}
                  {r.institution ? ` - ${r.institution}` : ''}
                </div>
              </div>
            </div>
            {r.triageScore !== null && (
              <span className="mono tiny" style={{ flex: 'none', color: BAND_TONE[r.triageBand ?? 'REVIEW'] }}>
                {r.triageScore}
              </span>
            )}
          </div>
          <div className="row between" style={{ gap: 8 }}>
            <StatusPill status={r.status} />
            <span className="tiny faint" style={{ flex: 'none' }}>
              {r.documentCount} doc{r.documentCount === 1 ? '' : 's'}
            </span>
          </div>
          {r.sharedDocuments > 0 && (
            <div className="row gap-8 mt-8">
              <Icon.alert width={13} height={13} style={{ color: 'var(--urgent)', flex: 'none', marginTop: 2 }} />
              <span className="tiny" style={{ color: 'var(--urgent)' }}>
                A submitted document is identical to one on{' '}
                {r.sharedDocuments === 1 ? 'another account' : `${r.sharedDocuments} other accounts`}
              </span>
            </div>
          )}
        </Card>
      ))}
    </div>
  )
}

const OUTCOMES: { id: ReviewOutcome; label: string; variant?: 'danger' | 'ghost'; note: string }[] = [
  { id: 'UNDER_REVIEW', label: 'Begin review', variant: 'ghost', note: 'Opened for review' },
  { id: 'INFO_REQUIRED', label: 'Request more information', variant: 'ghost', note: 'Further information required' },
  { id: 'REJECTED', label: 'Reject', variant: 'danger', note: 'No matching registration found' },
]

function ApplicantSheet({ applicant, onClose, onDecided }: {
  applicant: ReviewApplicant; onClose: () => void; onDecided: () => void
}) {
  const [history, setHistory] = useState<ReviewEvent[]>([])
  const [docs, setDocs] = useState<CredentialDoc[]>([])
  const [opening, setOpening] = useState('')
  const { busy, run } = useAction()
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    reviewHistory(applicant.userId).then(setHistory).catch(() => setHistory([]))
    applicantDocuments(applicant.userId).then(setDocs).catch(() => setDocs([]))
  }, [applicant.userId])

  const view = async (d: CredentialDoc) => {
    setOpening(d.documentId); setErr('')
    const r = await openCredential(d.documentId)
    setOpening('')
    if (!r.ok) { setErr(r.error); return }
    window.open(r.url, '_blank', 'noopener,noreferrer')
  }

  const isStudent = applicant.category === 'MEDICAL_STUDENT' || applicant.role === 'MEDICAL_STUDENT'
  const approveTo: ReviewOutcome = isStudent ? 'INSTITUTION_VERIFIED' : 'PROFESSIONAL_VERIFIED'

  /*
   * One decision per applicant, even on a double tap.
   *
   * useAction holds a synchronous latch, so the second tap is ignored
   * rather than racing the first. `disabled` alone could not do this:
   * it only applies after React re-renders, and two taps in the same
   * frame both see the enabled button. decide_review() is idempotent
   * server-side, but a duplicate would still write a second audit row
   * and a second review_events entry.
   */
  const decide = (outcome: ReviewOutcome, fallback: string) => run(async () => {
    setErr('')
    const r = await decideReview(applicant.userId, outcome, note.trim() || fallback)
    if (!r.ok) { setErr(r.error); return }
    audit('VERIFICATION_STATUS_CHANGED', 'SUCCESS', `${applicant.userId.slice(0, 8)} -> ${outcome}`)
    onDecided()
  })

  return (
    <Sheet onClose={onClose} title="Application">
      <div className="stack gap-14">
        <div>
          <div className="strong" style={{ fontSize: 17 }}>{applicant.legalName || applicant.displayName}</div>
          <div className="tiny faint mt-4">Known in the app as {applicant.displayName || '-'}</div>
        </div>

        {applicant.sharedDocuments > 0 && (
          <Card className="card--urgent stack gap-6">
            <div className="row gap-10">
              <Icon.alert width={16} height={16} style={{ color: 'var(--urgent)', flex: 'none', marginTop: 1 }} />
              <div>
                <div className="small strong">Document already used elsewhere</div>
                <p className="tiny faint mt-4">
                  A file in this application is byte-identical to one on{' '}
                  {applicant.sharedDocuments === 1 ? 'another account' : `${applicant.sharedDocuments} other accounts`}.
                  Open the documents and compare them before deciding - a faculty letter issued to a
                  whole cohort is innocent, a copied student card is not.
                </p>
              </div>
            </div>
          </Card>
        )}

        {applicant.triageScore !== null && (
          <Card className="card--quiet stack gap-8">
            <div className="row between">
              <span className="tiny strong">Triage score</span>
              <span className="mono small" style={{ color: BAND_TONE[applicant.triageBand ?? 'REVIEW'] }}>
                {applicant.triageScore} / 100
              </span>
            </div>
            {applicant.triageReasons.map((why) => (
              <div key={why} className="tiny faint">- {why}</div>
            ))}
          </Card>
        )}

        <Card className="stack gap-2">
          <Row label="Claimed role" value={(applicant.category ?? applicant.role).replace(/_/g, ' ').toLowerCase()} />
          <Row label="Institution" value={applicant.institution ?? 'Not provided'} />
          <Row label="Registry body" value={applicant.registryBody ?? 'Not provided'} />
          <Row label="Registration number"
            value={applicant.registrationNumber
              ? <span className="mono">{applicant.registrationNumber}</span>
              : 'Not provided'} />
          <Row label="Date of birth" value={applicant.dateOfBirth ?? 'Not provided'} />
          <Row label="SA ID" value={applicant.saIdLastFour ? <span className="mono">•••• •• {applicant.saIdLastFour}{applicant.saIdVerified ? ' · verified' : ''}</span> : 'Not provided'} />
          <Row label="Documents" value={String(applicant.documentCount)} />
          <Row label="Current status" value={<StatusPill status={applicant.status} />} />
        </Card>
        {applicant.dateOfBirth && applicant.saIdLastFour && (
          <Card className="card--quiet">
            <p className="tiny faint">Cross-check: SA ID first 6 digits must encode the DOB above. Mismatch = request more information, not verify. Full ID hash is never shown - only last 4.</p>
          </Card>
        )}

        {docs.length > 0 && (
          <>
            <div className="eyebrow mt-8">Submitted evidence</div>
            <Card style={{ padding: '2px 16px' }}>
              {docs.map((d, i) => (
                <button key={d.documentId} className="listrow"
                  style={i === docs.length - 1 ? { borderBottom: 0 } : undefined}
                  disabled={opening === d.documentId}
                  onClick={() => view(d)}>
                  <span className="listrow__icon"><Icon.doc width={17} height={17} /></span>
                  <span className="grow stack gap-2" style={{ minWidth: 0 }}>
                    <span className="small strong">{d.kind.replace(/_/g, ' ').toLowerCase()}</span>
                    <span className="tiny faint" style={{ wordBreak: 'break-all' }}>
                      {d.filename} - {Math.round(d.sizeBytes / 1024)} KB
                    </span>
                  </span>
                  <span className="tiny faint" style={{ flex: 'none' }}>
                    {opening === d.documentId ? 'Opening...' : 'View'}
                  </span>
                </button>
              ))}
            </Card>
            <p className="tiny faint">
              Opening a document is recorded in the audit log against your
              account. Links expire after two minutes.
            </p>
          </>
        )}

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
          {/*
            * Explicit variant, not the default.
            *
            * The default primary resolves its background from --accent, and the
            * admin console renders outside PhoneShell - so when the accent token was
            * missing this button rendered as bare text while the ghost and danger
            * buttons below it still looked like buttons. Naming the variant makes the
            * primary look the same as every other primary in the app.
            */}
          {/*
            * Inline colours, not a class.
            *
            * This is the primary action of the whole desk and it has now twice
            * rendered as bare text: the button takes its background from --accent,
            * which is declared on [data-experience] wrappers, and the console is
            * rendered outside PhoneShell. A class rule fixed it once and something
            * later in the cascade undid it. An inline style cannot be overridden by a
            * later rule, so the one button that must always look like a button now
            * says so in the markup.
            */}
          <Button size="wide" disabled={busy}
            style={{
              background: 'var(--accent, #0284C7)',
              color: 'var(--accent-ink, #FFFFFF)',
              fontWeight: 650,
              boxShadow: 'var(--shadow-1)',
              opacity: busy ? 0.5 : 1,
            }}
            onClick={() => decide(approveTo, isStudent ? 'Enrolment confirmed' : 'Registration confirmed')}>
            {busy ? 'Recording...' : isStudent ? 'Confirm enrolment' : 'Verify registration'}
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
                    <span className="faint">{(h.from ?? '-').replace(/_/g, ' ').toLowerCase()}</span>
                    {' -> '}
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
          Decisions are recorded against your account and cannot be edited or
          deleted. A reviewer may not decide their own application.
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

export { bulkDecide }
