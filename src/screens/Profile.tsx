import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Icon, Metric, PasswordInput, Sheet, fmtDate, fmtDateTime } from '../components/ui'
import { NavBar } from '../components/shell'
import {
  advanceVerification, changeExperience, checkPassword, logout, useApp,
} from '../lib/app'
import { listTotpFactors, signInTotp } from '../lib/auth/supabaseAuth'
import { audit, markStepUp, currentSession } from '../lib/store'
import { maskCredential } from '../lib/crypto'
import { APP_VERSION } from '../lib/version'
import { QuickThemeToggle } from './Accessibility'
import {
  SENSITIVE_OPERATIONS, professionalFeaturesUnlocked, stepUpValid,
  type SensitiveOperation,
} from '../lib/rbac'
import type { VerificationStatus } from '../lib/types'

// ── Step-up gate (17) ────────────────────────────────────────
/*
 * Re-authentication before a sensitive operation.
 *
 * Until v2.10.10 this sheet was theatre: both buttons called markStepUp()
 * and ran the operation, verifying nothing. Worse, the primary action was
 * "Use passkey", which the app cannot do at all - WebAuthn binds a
 * credential to a registered domain and this runs from https://localhost in
 * a WebView, which is why passkeys were scoped out in the first place.
 *
 * It now performs a real check, picked on open:
 *   - a verified TOTP factor on the account  -> six-digit code, verified by
 *     Supabase through challengeAndVerify, which also raises the session to
 *     AAL2 rather than just setting a local timestamp;
 *   - otherwise                              -> the account password,
 *     re-entered and checked against the backend.
 * Only a successful verification calls markStepUp().
 */
export function useStepUp() {
  const [pending, setPending] = useState<{ op: SensitiveOperation; run: () => void } | null>(null)
  const [method, setMethod] = useState<'totp' | 'password' | null>(null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const s = useApp()
  const session = currentSession(s)

  const require = (op: SensitiveOperation, run: () => void) => {
    if (stepUpValid(session?.lastStepUpAt)) { run(); return }
    audit('STEP_UP_REQUIRED', 'SUCCESS', op)
    setCode(''); setPassword(''); setError(''); setMethod(null)
    setPending({ op, run })
    // Which challenge to present depends on what the account actually has.
    void listTotpFactors()
      .then((ids) => setMethod(ids.length > 0 ? 'totp' : 'password'))
      .catch(() => setMethod('password'))
  }

  const close = () => { setPending(null); setMethod(null); setCode(''); setPassword(''); setError('') }

  const succeed = (op: SensitiveOperation, run: () => void) => {
    markStepUp()
    audit('STEP_UP_SUCCESS', 'SUCCESS', op)
    close()
    run()
  }

  const submit = async () => {
    if (!pending || busy) return
    setBusy(true); setError('')
    try {
      if (method === 'totp') {
        const res = await signInTotp(code)
        if (!res.ok) {
          audit('STEP_UP_FAILURE', 'FAILURE', `${pending.op}: ${res.error}`)
          setError(res.error); return
        }
      } else {
        const email = s.auth?.email ?? ''
        const ok = email ? await checkPassword(email, password) : false
        if (!ok) {
          audit('STEP_UP_FAILURE', 'FAILURE', `${pending.op}: password rejected`)
          setError('That password does not match this account.'); return
        }
      }
      succeed(pending.op, pending.run)
    } finally {
      setBusy(false)
    }
  }

  const ready = method === 'totp' ? code.length === 6 : password.length > 0

  const modal = pending ? (
    <Sheet onClose={close} title="Verify it's you">
      <p className="small dim">
        To continue with <span className="strong" style={{ color: 'var(--text)' }}>{SENSITIVE_OPERATIONS[pending.op].toLowerCase()}</span>,
        confirm your identity again.
      </p>

      {method === null && <p className="small faint mt-24">Checking how this account signs in...</p>}

      {method === 'totp' && (
        <div className="stack gap-10 mt-24">
          <label className="label" htmlFor="stepup-code">Code from your authenticator app</label>
          <input
            id="stepup-code"
            className="input"
            inputMode="numeric"
            autoComplete="one-time-code"
            /* 12, not 6: Google Authenticator copies codes as "855 636" and a
               maxLength of 6 truncated the paste before onChange ever saw the
               last digit. The value is stripped to digits here instead. */
            maxLength={12}
            placeholder="123456"
            value={code}
            onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError('') }}
          />
        </div>
      )}

      {method === 'password' && (
        <div className="stack gap-10 mt-24">
          <label className="label" htmlFor="stepup-pw">Your account password</label>
          <PasswordInput
            id="stepup-pw"
            value={password}
            onChange={(v) => { setPassword(v); setError('') }}
            autoComplete="current-password"
            placeholder="Enter your password"
          />
        </div>
      )}

      {error && <p className="small mt-12" style={{ color: 'var(--urgent)' }}>{error}</p>}

      <div className="stack gap-10 mt-24">
        <Button onClick={() => void submit()} disabled={!ready || busy || method === null}>
          {busy ? 'Checking...' : 'Confirm'}
        </Button>
        <Button variant="quiet" onClick={close}>Cancel</Button>
      </div>

      <p className="tiny faint mt-16">
        A step-up stays valid for 5 minutes. A stolen unlocked phone should not equal a
        full account takeover.
      </p>
    </Sheet>
  ) : null

  return { require, modal }
}

// ── Profile ──────────────────────────────────────────────────
export default function Profile() {
  const nav = useNavigate()
  const s = useApp()
  const unread = s.notifications.filter((n) => !n.acknowledged).length
  const isMedical = s.identity?.experience === 'MEDICAL_TRAINEE'
  const status = s.identity?.verificationStatus
  const needsAttention = isMedical && !professionalFeaturesUnlocked(status)

  return (
    <div className="screen stack gap-14">
      <div className="row between" style={{ paddingTop: 10 }}>
        <h1>Profile</h1>
        <QuickThemeToggle />
      </div>

      <Card className="row gap-14" onClick={() => nav('/app/profile/account')}>
        <span className="avatar">
          {s.identity?.avatar
            ? <img src={s.identity.avatar} alt="" />
            : <span className="avatar__initials">
                {(s.identity?.displayName ?? 'U')[0].toUpperCase()}
              </span>}
        </span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="strong" style={{ fontSize: 16 }}>{s.identity?.legalName}</div>
          <div className="tiny faint mt-4" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {s.auth?.email}
          </div>
          {s.identity?.saIdLastFour && (
            <div className="tiny faint mt-4" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              SA ID •••• •• {s.identity.saIdLastFour} {s.identity.saIdVerified ? '· verified' : '· pending verification'}
            </div>
          )}
        </div>
        <Icon.chev width={17} height={17} style={{ color: 'var(--text-faint)', flex: 'none' }} />
      </Card>

      {/* Role indicator (§4.1) */}
      <Card onClick={() => nav('/app/profile/experience')}>
        <div className="row between">
          <div>
            <div className="eyebrow">Experience</div>
            <div className="strong mt-8">{isMedical ? 'Medical Trainee' : 'Patient'}</div>
          </div>
          <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)' }} />
        </div>
      </Card>

      {isMedical && (
        <Card onClick={() => nav('/app/profile/verification')}>
          <div className="row between">
            <div className="row gap-12">
              {/* The tab-bar dot is driven by this row. Mark it here too, so
                  opening Profile immediately shows WHAT needs attention
                  rather than leaving the user hunting through the sections. */}
              <span className="listrow__icon" style={{ position: 'relative' }}>
                <Icon.shield width={17} height={17} />
                {needsAttention && <span className="tab__dot" style={{ top: -2, right: -2 }} />}
              </span>
              <div>
                <div className="strong small">Professional verification</div>
                <div className="tiny mt-4"><StatusPill status={status} /></div>
              </div>
            </div>
            <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)' }} />
          </div>
          {needsAttention && (
            <p className="tiny faint mt-12">
              {status === 'INFO_REQUIRED'
                ? 'The review desk has asked for more information.'
                : status === 'REJECTED'
                ? 'This application was not successful. Open for the reviewer note.'
                : status === 'EXPIRED'
                ? 'Verification has expired and needs renewing.'
                : 'Waiting on the review desk. Nothing further is needed from you.'}
            </p>
          )}
        </Card>
      )}

      <div className="eyebrow mt-8">Security</div>
      <Card style={{ padding: '2px 16px' }}>
        {[
          { icon: 'lock' as const, t: 'Sign-in and MFA', to: '/app/profile/security' },
          { icon: 'device' as const, t: 'Logged-in devices', to: '/app/profile/devices', badge: String(s.sessions.filter((x) => !x.revoked).length) },
          { icon: 'bell' as const, t: 'Security notifications', to: '/app/profile/notifications', badge: unread ? String(unread) : undefined },
          { icon: 'history' as const, t: 'Activity log', to: '/app/profile/audit' },
        ].map((x) => {
          const I = Icon[x.icon]
          return (
            <button className="listrow" key={x.t} onClick={() => nav(x.to)}>
              <span className="listrow__icon"><I width={17} height={17} /></span>
              <span className="grow small">{x.t}</span>
              {x.badge && <span className="badge badge--accent">{x.badge}</span>}
              <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)' }} />
            </button>
          )
        })}
      </Card>

      <div className="eyebrow mt-8">Reminders</div>
      <Card style={{ padding: '2px 16px' }}>
        <button className="listrow" onClick={() => nav('/app/profile/reminders')}>
          <span className="listrow__icon"><Icon.clock width={17} height={17} /></span>
          <span className="grow stack gap-2">
            <span className="small strong">Daily reminder</span>
            <span className="tiny faint">
              {isMedical
                ? 'A nudge to train, and how close you are to your best'
                : 'A check-in, and a way back to your calm tools'}
            </span>
          </span>
          <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)' }} />
        </button>
      </Card>

      <div className="eyebrow mt-8">Accessibility</div>
      <Card style={{ padding: '2px 16px' }}>
        <button className="listrow" onClick={() => nav('/app/profile/accessibility')}>
          <span className="listrow__icon"><Icon.calm width={17} height={17} /></span>
          <span className="grow stack gap-2">
            <span className="small strong">Display and text</span>
            <span className="tiny faint">Day/night, contrast, text size, typeface</span>
          </span>
          <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)' }} />
        </button>
      </Card>

      <div className="eyebrow mt-8">Data and privacy</div>
      <Card style={{ padding: '2px 16px' }}>
        {[
          { icon: 'doc' as const, t: 'Your data', to: '/app/profile/data' },
          { icon: 'shield' as const, t: 'Where your data lives', to: '/app/profile/domains' },
          { icon: 'info' as const, t: 'Consents', to: '/app/profile/consents' },
        ].map((x) => {
          const I = Icon[x.icon]
          return (
            <button className="listrow" key={x.t} onClick={() => nav(x.to)}>
              <span className="listrow__icon"><I width={17} height={17} /></span>
              <span className="grow small">{x.t}</span>
              <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)' }} />
            </button>
          )
        })}
      </Card>

      <Button variant="ghost" onClick={async () => { await logout(); nav('/login', { replace: true }) }}>
        <Icon.logout width={17} height={17} /> Sign out
      </Button>

      <Button variant="quiet" onClick={() => nav('/reset?keep=theme')}>
        Reset prototype data
      </Button>

      {/* Identifies the running build. Without this there is no way to tell a
          stale APK from a current one by looking at the phone. */}
      <p className="tiny faint center" style={{ marginTop: 4 }}>
        Synaptix v{APP_VERSION} · build {__BUILD_ID__}
      </p>
      <div style={{ height: 8 }} />
    </div>
  )
}

export function StatusPill({ status }: { status?: VerificationStatus }) {
  const map: Record<string, { c: string; t: string }> = {
    UNVERIFIED: { c: '', t: 'Unverified' },
    PENDING: { c: 'badge--watch', t: 'Pending' },
    UNDER_REVIEW: { c: 'badge--watch', t: 'Under review' },
    INFO_REQUIRED: { c: 'badge--watch', t: 'Information required' },
    INSTITUTION_VERIFIED: { c: 'badge--good', t: 'Institution verified' },
    PROFESSIONAL_VERIFIED: { c: 'badge--good', t: 'Professional verified' },
    REJECTED: { c: 'badge--urgent', t: 'Rejected' },
    SUSPENDED: { c: 'badge--urgent', t: 'Suspended' },
    EXPIRED: { c: 'badge--urgent', t: 'Expired' },
  }
  const v = map[status ?? 'UNVERIFIED'] ?? map.UNVERIFIED
  return <span className={`badge ${v.c}`}>{v.t}</span>
}

// ── Experience switcher (§4.1) ───────────────────────────────
export function ExperienceSettings() {
  const s = useApp()
  const nav = useNavigate()
  const { require, modal } = useStepUp()
  const [confirm, setConfirm] = useState<'PATIENT' | 'MEDICAL_TRAINEE' | null>(null)
  const current = s.identity?.experience ?? 'PATIENT'
  const canMedical = s.identity?.role !== 'PATIENT'

  return (
    <div className="screen">
      <NavBar title="Experience" />
      <div className="stack gap-14">
        <Card className="card--quiet">
          <p className="small dim">
            Your experience shapes navigation, language and defaults. It is a persistent
            profile, not a mode you toggle between.
          </p>
        </Card>

        {([
          { id: 'PATIENT' as const, t: 'Patient', b: 'Home · Health · Calm · Profile', avail: true },
          { id: 'MEDICAL_TRAINEE' as const, t: 'Medical Trainee', b: 'Home · Train · Scores · Profile', avail: canMedical },
        ]).map((o) => (
          <Card key={o.id} className={current === o.id ? 'card--accent' : ''}
            onClick={o.avail && current !== o.id ? () => setConfirm(o.id) : undefined}>
            <div className="row between">
              <div>
                <div className="strong">{o.t}</div>
                <div className="tiny faint mt-4">{o.b}</div>
              </div>
              {current === o.id
                ? <span className="badge badge--accent">Current</span>
                : o.avail ? <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)' }} />
                : <span className="badge">Requires medical role</span>}
            </div>
          </Card>
        ))}

        <Card className="card--quiet">
          <p className="tiny faint">
            Switching experience never changes what you are permitted to access. Access is
            decided by your role and verification status on the server.
          </p>
        </Card>
      </div>

      {confirm && (
        <Sheet onClose={() => setConfirm(null)} title="Change your experience?">
          <p className="small dim">
            Synaptix will restructure around the {confirm === 'PATIENT' ? 'patient' : 'medical trainee'} experience.
            Your data stays exactly where it is.
          </p>
          <div className="stack gap-10 mt-24">
            <Button onClick={() => require('CHANGE_EXPERIENCE', () => { changeExperience(confirm); setConfirm(null); nav('/app/home') })}>
              Change experience
            </Button>
            <Button variant="quiet" onClick={() => setConfirm(null)}>Cancel</Button>
          </div>
        </Sheet>
      )}
      {modal}
    </div>
  )
}

// ── Professional verification dashboard (§22, §23) ───────────
export function ProfessionalVerification() {
  const s = useApp()
  const p = s.professional
  const status = s.identity?.verificationStatus ?? 'UNVERIFIED'
  const { require, modal } = useStepUp()
  const isStudent = p?.category === 'MEDICAL_STUDENT'
  const target: VerificationStatus = isStudent ? 'INSTITUTION_VERIFIED' : 'PROFESSIONAL_VERIFIED'

  const stages = [
    { s: 'PENDING', t: 'Submitted', b: 'Your details are queued for verification.' },
    { s: 'UNDER_REVIEW', t: 'Under review', b: 'Checked against the register and your documents.' },
    { s: target, t: isStudent ? 'Institution verified' : 'Professional verified', b: 'Full access granted.' },
  ]
  const currentIdx = stages.findIndex((x) => x.s === status)
  const verified = status === 'PROFESSIONAL_VERIFIED' || status === 'INSTITUTION_VERIFIED'

  return (
    <div className="screen">
      <NavBar title="Professional verification" />
      <div className="stack gap-14">
        {status === 'EXPIRED' && (
          <Card className="card--urgent">
            <div className="row gap-10">
              <Icon.alert width={18} height={18} style={{ color: 'var(--urgent)', flex: 'none', marginTop: 2 }} />
              <div className="grow">
                <div className="strong small">Verification expired</div>
                <p className="tiny faint mt-4">Some professional features have been temporarily restricted.</p>
              </div>
            </div>
            <div className="mt-16">
              {/* A request to be looked at again, not a grant. UNDER_REVIEW
                  confers nothing; only the review desk can verify. */}
              <Button onClick={() => advanceVerification('UNDER_REVIEW', 'Re-verification requested by applicant')}>
                Request re-verification
              </Button>
            </div>
          </Card>
        )}

        <Card className="stack gap-14">
          <div className="row between wrap gap-8">
            <div className="eyebrow">Professional status</div>
            <StatusPill status={status} />
          </div>
          <div className="stack gap-10">
            <Check on={!!s.auth?.emailVerifiedAt} label="Email verified" />
            <Check on={!!s.auth?.phoneVerifiedAt} label="Phone verified" />
            <Check on={!!s.identity?.identityVerified} label="Identity verified" />
            <Check on={verified} label={isStudent ? 'Medical student status verified' : 'Professional registration verified'} />
          </div>
        </Card>

        <Card className="stack gap-2">
          <Metric label="Professional category" value={(p?.category ?? '').replace(/_/g, ' ').toLowerCase()} />
          {p?.institution && <Metric label="Institution" value={p.institution} />}
          {p?.registryBody && <Metric label="Regulatory body" value={p.registryBody.split('—')[0].trim()} />}
          <Metric label="Registration" value={<span className="mono">{maskCredential(p?.registrationNumber)}</span>} />
          <Metric label="Verification date" value={p?.verifiedAt ? fmtDate(p.verifiedAt) : '—'} />
          <Metric label="Next verification" value={p?.expiresAt ? fmtDate(p.expiresAt) : '—'} />
        </Card>

        {!verified && status !== 'EXPIRED' && (
          <Card>
            <div className="eyebrow" style={{ marginBottom: 14 }}>Progress</div>
            <div className="timeline">
              {stages.map((st, k) => (
                <div className="tl" key={st.t}>
                  <div className="tl__rail">
                    <span className="tl__node" data-state={k < currentIdx ? 'done' : k === currentIdx ? 'active' : 'idle'} />
                    {k < stages.length - 1 && <span className="tl__line" />}
                  </div>
                  <div className="tl__body">
                    <div className="small strong" style={{ opacity: k <= currentIdx ? 1 : .5 }}>{st.t}</div>
                    <div className="tiny faint mt-4">{st.b}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {p && p.evidence.length > 0 && (
          <Card className="stack gap-12">
            <div className="eyebrow">Submitted documents</div>
            {p.evidence.map((d) => (
              <div className="row gap-12" key={d.documentId}>
                <span className="listrow__icon"><Icon.lock width={16} height={16} /></span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="small strong" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.filename}</div>
                  <div className="tiny faint">{d.kind.replace(/_/g, ' ').toLowerCase()} · encrypted</div>
                </div>
                <Button size="sm" variant="ghost"
                  onClick={() => require('VIEW_CREDENTIAL_DOC', () => audit('HEALTH_RECORD_VIEW', 'SUCCESS', `credential ${d.documentId.slice(0, 8)}`))}>
                  View
                </Button>
              </div>
            ))}
            <p className="tiny faint">
              Opening a document issues a short-lived signed URL and writes an audit entry.
            </p>
          </Card>
        )}

        {p && p.reviewNotes.length > 0 && (
          <Card className="stack gap-10">
            <div className="eyebrow">Review history</div>
            {[...p.reviewNotes].reverse().map((r, k) => (
              <div key={k} className="stack gap-2">
                <div className="small">{r.from.replace(/_/g, ' ').toLowerCase()} → {r.to.replace(/_/g, ' ').toLowerCase()}</div>
                <div className="tiny faint">{fmtDateTime(r.at)} · {r.actor}{r.note ? ` · ${r.note}` : ''}</div>
              </div>
            ))}
          </Card>
        )}

        {/* The applicant cannot decide their own application.
            These controls used to live here, which meant a trainee could
            press "professional verified" and promote themselves — exactly
            what §3 forbids. Decisions now happen only on the review desk
            (the /admin console), and the database refuses any other route: see
            identity.reject_self_promotion() and identity.decide_review()
            in migration 0005. Removing the buttons is the cosmetic half;
            the enforcement is server-side and holds even if the client
            is tampered with. */}
        <Card className="card--quiet stack gap-8">
          <div className="row gap-10">
            <Icon.shield width={16} height={16} style={{ color: 'var(--text-faint)', flex: 'none', marginTop: 1 }} />
            <div>
              <div className="small strong">Decided by the review desk</div>
              <p className="tiny faint mt-4">
                Your status can only be changed by a Synaptix reviewer, never by
                you and never by this app. You will be notified when a decision
                is recorded.
              </p>
            </div>
          </div>
        </Card>
      </div>
      {modal}
    </div>
  )
}

function Check({ on, label }: { on: boolean; label: string }) {
  return (
    <div className="row gap-10">
      {on
        ? <Icon.check width={15} height={15} style={{ color: 'var(--good)', flex: 'none' }} />
        : <span className="dot" style={{ color: 'var(--text-faint)' }} />}
      <span className="small" style={{ color: on ? 'var(--text)' : 'var(--text-faint)' }}>{label}</span>
    </div>
  )
}
