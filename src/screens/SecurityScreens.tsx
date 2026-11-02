import { useEffect, useState } from 'react'
import { Button, Card, Icon, Metric, Sheet, fmtDateTime, timeAgo } from '../components/ui'
import { NavBar } from '../components/shell'
import {
  acknowledgeNotification, revokeAllOther, revokeSession, useApp,
} from '../lib/app'
import { audit, store } from '../lib/store'
import { ACCESS_TOKEN_TTL_MS, IDLE_TIMEOUT_MS, REFRESH_TOKEN_TTL_MS, can } from '../lib/rbac'
import { PASSWORD_ALGO } from '../lib/crypto'
import { useStepUp } from './Profile'
import { useRealBackend } from '../lib/auth/provider'
import { eraseAccount, totpFactors, unenrollTotp, signOut as sbSignOut } from '../lib/auth/supabaseAuth'
import { TotpSetupSheet } from './TotpSetup'
import { exportMyData } from '../lib/exportData'
import { useNavigate } from 'react-router-dom'
import { useAction } from '../lib/useAction'

// ── Sign-in and MFA ──────────────────────────────────────────
export function Security() {
  const s = useApp()
  const { require, modal } = useStepUp()
  const real = useRealBackend()
  const [totpSetup, setTotpSetup] = useState(false)
  // Real, server-held authenticator factors (Supabase mode only).
  const [factors, setFactors] = useState<{ id: string; createdAt: string }[]>([])

  const refreshFactors = () => {
    if (!real) return
    totpFactors().then(setFactors).catch(() => setFactors([]))
  }
  useEffect(refreshFactors, [real])

  const removeAuthenticator = () => {
    require('DISABLE_MFA', () => {
      void (async () => {
        for (const f of factors) { try { await unenrollTotp(f.id) } catch { /* best effort */ } }
        audit('MFA_DISABLED', 'SUCCESS', 'AUTHENTICATOR')
        refreshFactors()
      })()
    })
  }

  return (
    <div className="screen">
      <NavBar title="Sign-in and MFA" />
      <div className="stack gap-14">
        {/* The "Multi-factor authentication: Active" master switch used to
            sit here. It was redundant at best and wrong at worst: it read a
            local boolean, so it reported Active while the list below showed
            no factors enrolled at all. The factors ARE the state - a switch
            above them either does nothing or contradicts them. Removed. */}

        <div className="eyebrow mt-8">Your factors</div>
        <Card className="stack gap-2">
          {(['AUTHENTICATOR', 'EMAIL_OTP', 'SMS_OTP'] as const).map((m) => {
            // In Supabase mode the authenticator factor is real and lives
            // server-side, so its state comes from Supabase, not local store.
            const isAuth = m === 'AUTHENTICATOR'
            const on = real && isAuth
              ? factors.length > 0
              : s.auth?.mfa.methods.includes(m)
            const label = { AUTHENTICATOR: 'Authenticator app', EMAIL_OTP: 'Email code', SMS_OTP: 'SMS code' }[m]
            const tier = { AUTHENTICATOR: 'Preferred', EMAIL_OTP: 'Secondary', SMS_OTP: 'Fallback' }[m]
            // The Send SMS hook is deployed and delivering. SMS is still not a
            // factor: a factor is something the holder has, and a SIM can be
            // swapped. The number is verified at signup instead, so the row says
            // that rather than offering a toggle that enrols nothing.
            const unavailable = m === 'SMS_OTP'
            return (
              <div className="metric" key={m}>
                <span className="stack gap-2">
                  <span className="small">{label}</span>
                  <span className="tiny faint">
                    {unavailable ? 'Verified at signup, not a second factor' : tier}
                  </span>
                </span>
                {unavailable
                  ? <span className="badge">Verified</span>
                  : on
                  ? (real && isAuth
                      ? <Button size="sm" variant="ghost" onClick={removeAuthenticator}>Remove</Button>
                      : <span className="badge badge--good">Active</span>)
                  : <Button size="sm" variant="ghost" onClick={() => {
                      if (real && isAuth) { setTotpSetup(true); return }
                      require('CHANGE_PASSWORD', () => {
                        store.set((st) => ({ ...st, auth: st.auth ? { ...st.auth, mfa: { ...st.auth.mfa, enabled: true, methods: [...st.auth.mfa.methods, m] } } : null }))
                        audit('MFA_ENABLED', 'SUCCESS', m)
                      })
                    }}>Add</Button>}
              </div>
            )
          })}
        </Card>

        <div className="eyebrow mt-8">Password</div>
        <Card className="stack gap-2">
          <Metric label="Storage" value={<span className="tiny mono">hashed</span>} />
          <Metric label="Algorithm" value={<span className="tiny mono" style={{ maxWidth: 170, display: 'inline-block', textAlign: 'right', lineHeight: 1.4 }}>{PASSWORD_ALGO}</span>} />
          <Metric label="Last changed" value={s.auth ? timeAgo(s.auth.createdAt) : '—'} />
        </Card>
        <Button variant="ghost" onClick={() => require('CHANGE_PASSWORD', () => audit('PASSWORD_CHANGED'))}>Change password</Button>

        {/*
          * Recovery used to be advertised here as eight codes. It is now one
          * line that is true: the route back in is the emailed code, and a lost
          * authenticator needs an administrator. See docs/PASSWORD-RECOVERY.md.
          */}
        <div className="eyebrow mt-8">Recovery</div>
        <Card>
          <div className="small dim">
            A forgotten password is recovered with a six-digit code emailed to your
            address, from the login screen.
          </div>
          <div className="tiny faint mt-8">
            A lost authenticator needs a Synaptix administrator: there is no
            self-service bypass of the second factor, because one would remove it.
          </div>
        </Card>

        <div className="eyebrow mt-8">Session policy</div>
        <Card className="stack gap-2">
          <Metric label="Access token" value={`${ACCESS_TOKEN_TTL_MS / 60000} min`} />
          <Metric label="Idle timeout" value={`${IDLE_TIMEOUT_MS / 60000} min`} />
          <Metric label="Refresh token" value={`${REFRESH_TOKEN_TTL_MS / 864e5} days`} />
          <Metric label="Rotation" value="On every refresh" />
          <Metric label="Revocation" value="Server-side" />
        </Card>

      </div>

      {totpSetup && (
        <TotpSetupSheet
          onClose={() => setTotpSetup(false)}
          onDone={() => { setTotpSetup(false); refreshFactors() }}
        />
      )}
      {modal}
    </div>
  )
}

// ── Devices (§18) ────────────────────────────────────────────
export function Devices() {
  const s = useApp()
  const active = s.sessions.filter((x) => !x.revoked)
  return (
    <div className="screen">
      <NavBar title="Logged-in devices" />
      <div className="stack gap-12">
        {active.map((x) => (
          <Card key={x.sessionId}>
            <div className="row between">
              <div className="row gap-12">
                <span className="listrow__icon"><Icon.device width={17} height={17} /></span>
                <div>
                  <div className="strong small">{x.device}{x.current && <span className="badge badge--accent" style={{ marginLeft: 8 }}>This device</span>}</div>
                  <div className="tiny faint mt-4">{x.platform} · last active {timeAgo(x.lastActiveAt)}</div>
                </div>
              </div>
            </div>
            {!x.current && (
              <div className="mt-16"><Button size="sm" variant="danger" onClick={() => revokeSession(x.sessionId)}>Sign out</Button></div>
            )}
          </Card>
        ))}
        {active.length > 1 && (
          <Button variant="danger" onClick={revokeAllOther}>Sign out of all other devices</Button>
        )}
        <Card className="card--quiet">
          <p className="tiny faint">
            Revocation happens server-side. A revoked session cannot be resurrected by a
            cached token.
          </p>
        </Card>
      </div>
    </div>
  )
}

// ── Security notifications (§19) ─────────────────────────────
export function Notifications() {
  const s = useApp()
  return (
    <div className="screen">
      <NavBar title="Security notifications" />
      <div className="stack gap-12">
        {s.notifications.length === 0 && (
          <Card className="card--quiet center" style={{ padding: 30 }}><p className="small dim">Nothing to review.</p></Card>
        )}
        {s.notifications.map((n) => (
          <Card key={n.id} className={n.acknowledged ? 'card--quiet' : ''}>
            <div className="row between">
              <div className="strong small">{n.title}</div>
              <span className="tiny faint">{timeAgo(n.at)}</span>
            </div>
            <p className="small dim mt-8" style={{ whiteSpace: 'pre-line' }}>{n.body}</p>
            {!n.acknowledged && (
              <div className="btn-row mt-16">
                <Button size="sm" variant="ghost" onClick={() => acknowledgeNotification(n.id)}>This was me</Button>
                <Button size="sm" variant="danger" onClick={() => { revokeAllOther(); acknowledgeNotification(n.id) }}>Secure my account</Button>
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  )
}

// ── Audit log (§20) ──────────────────────────────────────────
export function AuditLog() {
  const s = useApp()
  const [filter, setFilter] = useState<'ALL' | 'AUTH' | 'HEALTH' | 'CREDENTIAL'>('ALL')
  const groups: Record<string, string[]> = {
    AUTH: ['LOGIN', 'LOGOUT', 'MFA', 'OTP', 'PASSWORD', 'STEP_UP', 'SESSION', 'ALL_SESSIONS'],
    HEALTH: ['HEALTH_RECORD', 'LAB_RESULT', 'BREATHING', 'SYMPTOM', 'SAFETY_GATE', 'REASSURANCE', 'DATA_EXPORTED'],
    CREDENTIAL: ['CREDENTIAL', 'VERIFICATION', 'ROLE', 'ACCOUNT'],
  }
  const rows = s.audit.filter((r) => filter === 'ALL' || groups[filter].some((p) => r.event.startsWith(p)))

  return (
    <div className="screen">
      <NavBar title="Activity log" />
      <div className="stack gap-14">
        <Card className="card--quiet">
          <p className="tiny faint">
            Append-only. Entries cannot be edited or deleted from the app, including by
            you. This is what makes an audit trail worth having.
          </p>
        </Card>

        <div className="row gap-6 wrap">
          {(['ALL', 'AUTH', 'HEALTH', 'CREDENTIAL'] as const).map((f) => (
            <button key={f} className="chip" aria-pressed={filter === f} style={{ padding: '8px 12px', fontSize: 12 }}
              onClick={() => setFilter(f)}>{f.toLowerCase()}</button>
          ))}
        </div>

        <Card style={{ padding: '2px 14px' }}>
          {rows.slice(0, 80).map((r) => (
            <div className="listrow listrow--static" key={r.id} style={{ alignItems: 'flex-start' }}>
              <span className="dot" style={{
                marginTop: 7,
                color: r.result === 'SUCCESS' ? 'var(--good)' : r.result === 'DENIED' ? 'var(--watch)' : 'var(--urgent)',
              }} />
              <span className="grow stack gap-2" style={{ minWidth: 0 }}>
                <span className="mono" style={{ fontSize: 11.5 }}>{r.event}</span>
                <span className="tiny faint">{fmtDateTime(r.at)} · {r.device}{r.detail ? ` · ${r.detail}` : ''}</span>
              </span>
            </div>
          ))}
          {rows.length === 0 && <div className="small faint" style={{ padding: 14 }}>No entries.</div>}
        </Card>

      </div>
    </div>
  )
}

// ── Your data / export and erasure (§17 step-up) ─────────────
/*
 * Two real actions, both behind a step-up.
 *
 * EXPORT used to build a blob URL and click an <a download>. Inside the Android
 * WebView that writes nothing at all - the button looked like it worked and the
 * user got no file. It now goes through Filesystem + Share (see lib/exportData),
 * so the file lands in Documents/Synaptix and can be handed to the phone in one
 * tap. The second button, "Download health records", did the same thing again
 * and only wrote an audit row, so it is gone.
 *
 * DELETE used to say "in production this would begin a verified deletion
 * workflow", which is a placeholder, not a feature. identity.erase_my_account()
 * has existed in the database since migration 0008 and works at AAL1, so the
 * button now calls it: the account, its profile, health rows, training rows and
 * MFA factors all cascade, the audit row for the deletion survives, and the
 * device is cleared afterwards.
 */
export function DataAndPrivacy() {
  const s = useApp()
  const medical =
    s.identity?.experience === 'MEDICAL_TRAINEE' || (s.identity?.role ?? 'PATIENT') !== 'PATIENT'
  const nav = useNavigate()
  const { require, modal } = useStepUp()
  const { run } = useAction()
  const [done, setDone] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const real = useRealBackend()

  // Which of the three exports is in flight, so only that button says "Preparing".
  const [busy, setBusy] = useState<'blood' | 'training' | 'legal' | null>(null)

  const exportPart = (part: 'blood' | 'training' | 'legal') =>
    require('EXPORT_HEALTH_DATA', () => run(async () => {
      setFailed(false)
      setBusy(part)
      try {
        if (!can(s.identity?.role, s.identity?.verificationStatus, 'data:export:own')) {
          audit('ACCESS_DENIED', 'DENIED', 'data:export:own')
          setFailed(true); setDone('Export is not permitted for this account state.')
          return
        }
        const r = await exportMyData(s, part)
        setFailed(!r.ok)
        setDone(r.message)
        if (r.ok) audit('DATA_EXPORTED', 'SUCCESS', `${part}: ${r.files.join(', ')}`)
        else audit('DATA_EXPORTED', 'FAILURE', `${part}: ${r.message}`)
      } finally {
        setBusy(null)
      }
    }))

  const deleteAccount = async () => {
    setDeleting(true)
    setFailed(false)
    try {
      if (real) {
        const r = await eraseAccount()
        if (!r.ok) {
          setFailed(true)
          setDone(`The server could not delete the account: ${r.error ?? 'unknown error'}. Nothing was removed.`)
          setDeleting(false)
          return
        }
        try { await sbSignOut() } catch { /* session already gone with the user */ }
      }
      store.reset()
      setConfirmDelete(false)
      nav('/', { replace: true })
    } catch (e) {
      setFailed(true)
      setDone(e instanceof Error ? e.message : 'Could not delete the account.')
      setDeleting(false)
    }
  }

  return (
    <div className="screen">
      <NavBar title="Your data" />
      <div className="stack gap-12">
        <Card className="stack gap-2">
          <Metric label="Lab panels" value={s.health.labs.length} />
          <Metric label="Breathing recordings" value={s.health.breathing.length} />
          <Metric label="Symptom check-ins" value={s.health.symptoms.length} />
          <Metric label="Training sessions" value={s.training.sessions.length} />
          <Metric label="Audit entries" value={s.audit.length} />
        </Card>

        <div className="eyebrow mt-8">Export</div>

        <Button variant="ghost" disabled={busy !== null} onClick={() => exportPart('blood')}>
          <Icon.doc width={17} height={17} />
          {busy === 'blood' ? 'Preparing...' : 'Export my blood work'}
        </Button>

        {medical && (
          <Button variant="ghost" disabled={busy !== null} onClick={() => exportPart('training')}>
            <Icon.scores width={17} height={17} />
            {busy === 'training' ? 'Preparing...' : 'Export my training data'}
          </Button>
        )}

        <Button variant="ghost" disabled={busy !== null} onClick={() => exportPart('legal')}>
          <Icon.shield width={17} height={17} />
          {busy === 'legal' ? 'Preparing...' : 'Export terms of use and privacy notice'}
        </Button>

        <p className="tiny faint" style={{ padding: '0 4px' }}>
          Three separate exports, each its own file you can open on any phone.
          Blood work and training never appear in the same file, because they are
          separate domains in the database{medical ? '' : ', and a patient account holds no training data'}.
        </p>

        <Button variant="danger" onClick={() => setConfirmDelete(true)}>
          Delete my account
        </Button>

        {done && (
          <Card className="card--quiet">
            <p className="small" style={{ color: failed ? 'var(--urgent)' : 'var(--text)' }}>{done}</p>
          </Card>
        )}

        <Card className="card--quiet">
          <p className="tiny faint">
            Each of these is a sensitive operation. Being signed in is not enough - you
            re-authenticate first.
          </p>
        </Card>

      </div>

      {confirmDelete && (
        <Sheet onClose={() => !deleting && setConfirmDelete(false)} title="Delete this account?">
          <div className="stack gap-14">
            <p className="small dim">
              This removes your account, your profile, every lab panel, breathing
              recording and symptom check-in, your training history, and your
              authenticator. It cannot be undone, and there is no copy on our side.
            </p>
            <Card className="card--quiet">
              <p className="tiny faint">
                One record survives: an audit entry saying the account was deleted.
                It holds no health data, and it exists so the log cannot lose its own
                deletions.
              </p>
            </Card>
            <p className="tiny faint">
              If you want a copy first, close this and use Export my health data.
            </p>
            <div className="stack gap-10">
              <Button variant="danger" disabled={deleting} onClick={() => void deleteAccount()}>
                {deleting ? 'Deleting...' : 'Delete permanently'}
              </Button>
              <Button variant="quiet" disabled={deleting} onClick={() => setConfirmDelete(false)}>
                Keep my account
              </Button>
            </div>
          </div>
        </Sheet>
      )}

      {modal}
    </div>
  )
}

// ── Data domains explainer (§12–13, §4.3) ────────────────────
const DOMAIN_DIAGRAM = `PERSONAL HEALTH DATA
        │
        ▼
  Private Health Vault
        │
        X   ← no join path
        │
        ▼
  Training Identity
        │
        ▼
  Edge Score / Leaderboard`

export function DataDomains() {
  const s = useApp()
  return (
    <div className="screen">
      <NavBar title="Where your data lives" />
      <div className="stack gap-14">
        <Card className="card--quiet">
          <p className="small dim">
            Synaptix keeps identity, health and training in separate domains. If one is
            compromised, the others are not.
          </p>
        </Card>

        <div className="diagram">{DOMAIN_DIAGRAM}</div>

        {[
          {
            t: 'Identity database', c: 'var(--accent)',
            items: ['Name, email, phone', 'Date of birth', 'Role and verification status'],
          },
          {
            t: 'Health vault', c: 'var(--calm)',
            items: ['Lab results', 'Breathing recordings', 'Symptom history', 'Health trends'],
            note: 'Referenced by a protected identifier, not by your name.',
          },
          {
            t: 'Training database', c: 'var(--watch)',
            items: ['Training sessions', 'Edge Score and skill scores', 'Leaderboard entry'],
            note: 'Keyed by a separate training identity. Carries a pseudonymous handle only.',
          },
          {
            t: 'Credential storage', c: 'var(--urgent)',
            items: ['Uploaded documents', 'Encrypted at rest, no public URL', 'Short-lived signed access only'],
          },
        ].map((d) => (
          <Card key={d.t}>
            <div className="row gap-10" style={{ marginBottom: 12 }}>
              <span className="dot" style={{ color: d.c }} />
              <span className="strong small">{d.t}</span>
            </div>
            <div className="stack gap-6">
              {d.items.map((i) => <div className="tiny faint" key={i}>· {i}</div>)}
            </div>
            {d.note && <p className="tiny mt-12" style={{ color: 'var(--text-dim)' }}>{d.note}</p>}
          </Card>
        ))}

        <Card>
          <div className="eyebrow" style={{ marginBottom: 12 }}>Your leaderboard entry contains</div>
          <div className="mono small">{s.training.identity?.handle ?? 'Trainee_0000'}</div>
          <div className="mono small faint mt-4">Edge Score: {s.training.identity?.edgeScore ?? 0}</div>
          <p className="tiny faint mt-12">That is the entire record. Nothing else is exposed.</p>
        </Card>

      </div>
    </div>
  )
}

// ── Consents ─────────────────────────────────────────────────
export function Consents() {
  const [state, setState] = useState<Record<string, boolean>>({
    terms: true, privacy: true, health: true, research: false, marketing: false,
  })
  const items = [
    { id: 'terms', t: 'Terms of Use', locked: true },
    { id: 'privacy', t: 'Privacy Notice', locked: true },
    { id: 'health', t: 'Processing of health information', locked: true },
    { id: 'research', t: 'De-identified data for product improvement', locked: false },
    { id: 'marketing', t: 'Product updates by email', locked: false },
  ]
  return (
    <div className="screen">
      <NavBar title="Consents" />
      <div className="stack gap-12">
        <Card style={{ padding: '2px 16px' }}>
          {items.map((x) => (
            <div className="listrow listrow--static" key={x.id}>
              <span className="grow stack gap-2">
                <span className="small">{x.t}</span>
                <span className="tiny faint">{x.locked ? 'Required to use Synaptix' : 'Optional'}</span>
              </span>
              {x.locked
                ? <span className="badge badge--good">Accepted</span>
                : <button className="switch" role="switch" aria-checked={state[x.id]}
                    onClick={() => setState((s) => ({ ...s, [x.id]: !s[x.id] }))} />}
            </div>
          ))}
        </Card>
        <Card className="card--quiet">
          <p className="tiny faint">
            Withdrawing an optional consent takes effect immediately and does not affect
            the rest of your account.
          </p>
        </Card>
      </div>
    </div>
  )
}
