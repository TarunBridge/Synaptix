import { useEffect, useState } from 'react'
import { Button, Card, Icon, Metric, Sheet, fmtDateTime, timeAgo, FillIn } from '../components/ui'
import { NavBar } from '../components/shell'
import {
  acknowledgeNotification, revokeAllOther, revokeSession, useApp,
} from '../lib/app'
import { audit, store } from '../lib/store'
import { ACCESS_TOKEN_TTL_MS, IDLE_TIMEOUT_MS, REFRESH_TOKEN_TTL_MS, can } from '../lib/rbac'
import { PASSWORD_ALGO } from '../lib/crypto'
import { useStepUp } from './Profile'
import { useRealBackend } from '../lib/auth/provider'
import { totpFactors, unenrollTotp } from '../lib/auth/supabaseAuth'
import { TotpSetupSheet } from './TotpSetup'
import * as deviceLock from '../lib/auth/deviceLock'

// ── Sign-in and MFA ──────────────────────────────────────────
export function Security() {
  const s = useApp()
  const { require, modal } = useStepUp()
  const [codes, setCodes] = useState(false)
  const real = useRealBackend()
  const [totpSetup, setTotpSetup] = useState(false)
  // Real, server-held authenticator factors (Supabase mode only).
  const [factors, setFactors] = useState<{ id: string; createdAt: string }[]>([])

  const refreshFactors = () => {
    if (!real) return
    totpFactors().then(setFactors).catch(() => setFactors([]))
  }
  useEffect(refreshFactors, [real])

  // ── Device unlock ──────────────────────────────────────────
  const [lockAvailable, setLockAvailable] = useState(false)
  const [lockKind, setLockKind] = useState<deviceLock.BiometryKind>('NONE')
  const [lockReason, setLockReason] = useState('Checking this device...')
  const [lockOn, setLockOn] = useState(deviceLock.isEnabled())
  const [lockBusy, setLockBusy] = useState(false)

  useEffect(() => {
    deviceLock.capability().then((c) => {
      setLockAvailable(c.available)
      setLockKind(c.kind)
      setLockReason(c.reason ?? '')
      // A lock that the device can no longer perform is worse than none: it
      // implies protection that is not there.
      if (!c.available && deviceLock.isEnabled()) {
        deviceLock.disable()
        setLockOn(false)
      }
    })
  }, [])

  const toggleLock = async () => {
    setLockBusy(true)
    if (lockOn) {
      // Turning protection OFF is a sensitive act: require the lock itself,
      // so a stranger holding an unlocked phone cannot quietly disable it.
      const ok = await deviceLock.verify('Confirm to turn off device unlock')
      if (ok) { deviceLock.disable(); setLockOn(false); audit('MFA_DISABLED', 'SUCCESS', 'DEVICE_UNLOCK') }
    } else {
      const ok = await deviceLock.enable()
      if (ok) { setLockOn(true); audit('MFA_ENABLED', 'SUCCESS', 'DEVICE_UNLOCK') }
    }
    setLockBusy(false)
  }

  const removeAuthenticator = () => {
    require('DISABLE_MFA', () => {
      void (async () => {
        for (const f of factors) { try { await unenrollTotp(f.id) } catch { /* best effort */ } }
        audit('MFA_DISABLED', 'SUCCESS', 'AUTHENTICATOR')
        refreshFactors()
      })()
    })
  }

  const toggleMfa = () => {
    require('DISABLE_MFA', () => {
      store.set((st) => ({
        ...st,
        auth: st.auth ? { ...st.auth, mfa: { ...st.auth.mfa, enabled: !st.auth.mfa.enabled } } : null,
      }))
      audit(s.auth?.mfa.enabled ? 'MFA_DISABLED' : 'MFA_ENABLED', 'SUCCESS')
    })
  }

  return (
    <div className="screen">
      <NavBar title="Sign-in and MFA" />
      <div className="stack gap-14">
        <Card className="stack gap-14">
          <div className="row between">
            <div>
              <div className="strong small">Multi-factor authentication</div>
              <div className="tiny faint mt-4">{s.auth?.mfa.enabled ? 'Active' : 'Off — not recommended'}</div>
            </div>
            <button className="switch" role="switch" aria-checked={!!s.auth?.mfa.enabled} onClick={toggleMfa} />
          </div>
        </Card>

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
            // The Send SMS hook exists but is not deployed against a paid
            // provider, so the row is shown honestly rather than failing.
            const unavailable = m === 'SMS_OTP'
            return (
              <div className="metric" key={m}>
                <span className="stack gap-2">
                  <span className="small">{label}</span>
                  <span className="tiny faint">
                    {unavailable ? 'Awaiting an SMS provider account' : tier}
                  </span>
                </span>
                {unavailable
                  ? <span className="badge">Soon</span>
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

        {/* Device unlock. Deliberately its own section, NOT a factor row:
            it is a local convenience lock, not an account credential, and
            grouping it with real MFA factors would overstate it. */}
        <div className="eyebrow mt-8">This device</div>
        <Card className="stack gap-12">
          <div className="row between gap-12">
            <div className="grow">
              <div className="strong small">{deviceLock.label(lockKind)}</div>
              <div className="tiny faint mt-4">
                {lockAvailable
                  ? 'Require unlock to reopen Synaptix on this device.'
                  : lockReason}
              </div>
            </div>
            <button className="switch" role="switch" aria-checked={lockOn}
              disabled={!lockAvailable || lockBusy} onClick={toggleLock} />
          </div>
          <p className="tiny faint">
            This protects the app on this handset only. It is not a way to sign
            in, and it proves nothing to the server - if you lose the phone,
            revoke the session under Logged-in devices.
          </p>
        </Card>

        <div className="eyebrow mt-8">Password</div>
        <Card className="stack gap-2">
          <Metric label="Storage" value={<span className="tiny mono">hashed</span>} />
          <Metric label="Algorithm" value={<span className="tiny mono" style={{ maxWidth: 170, display: 'inline-block', textAlign: 'right', lineHeight: 1.4 }}>{PASSWORD_ALGO}</span>} />
          <Metric label="Last changed" value={s.auth ? timeAgo(s.auth.createdAt) : '—'} />
        </Card>
        <Button variant="ghost" onClick={() => require('CHANGE_PASSWORD', () => audit('PASSWORD_CHANGED'))}>Change password</Button>

        <div className="eyebrow mt-8">Recovery</div>
        <Card>
          <div className="row between">
            <div>
              <div className="small strong">Recovery codes</div>
              <div className="tiny faint mt-4">{s.auth?.mfa.recoveryCodes.length ?? 0} unused</div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => require('DISABLE_MFA', () => setCodes(true))}>Show</Button>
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

        <FillIn>
          <strong>To fill in:</strong> the managed identity platform (Auth0 / Entra /
          Cognito / Keycloak) and its tenant configuration. Building this layer in-house
          is not recommended.
        </FillIn>
      </div>

      {codes && (
        <Sheet onClose={() => setCodes(false)} title="Recovery codes">
          <p className="small dim">Store these somewhere safe and offline. Each one works once.</p>
          <Card className="mt-16 stack gap-8">
            {s.auth?.mfa.recoveryCodes.map((c) => <div className="mono small" key={c}>{c}</div>)}
          </Card>
          <div className="mt-16"><Button variant="ghost" onClick={() => setCodes(false)}>Done</Button></div>
        </Sheet>
      )}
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
        <FillIn>
          <strong>To fill in:</strong> push/email delivery for these events and the
          incident-response runbook triggered by "Secure my account".
        </FillIn>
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

        <FillIn>
          <strong>To fill in:</strong> log shipping to a WORM store or SIEM, retention
          period, and which events page an on-call engineer.
        </FillIn>
      </div>
    </div>
  )
}

// ── Your data / export (§17 step-up) ─────────────────────────
export function DataAndPrivacy() {
  const s = useApp()
  const { require, modal } = useStepUp()
  const [done, setDone] = useState<string | null>(null)

  const exportData = () => require('EXPORT_HEALTH_DATA', () => {
    if (!can(s.identity?.role, s.identity?.verificationStatus, 'data:export:own')) {
      audit('ACCESS_DENIED', 'DENIED', 'data:export:own'); setDone('Export is not permitted for this account state.'); return
    }
    audit('DATA_EXPORTED')
    const payload = {
      exportedAt: new Date().toISOString(),
      identity: s.identity,
      health: s.health,
      training: s.training,
      note: 'Training data and health data are exported from separate domains.',
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'synaptix-export.json'; a.click()
    URL.revokeObjectURL(url)
    setDone('Export downloaded.')
  })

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

        <Button variant="ghost" onClick={exportData}>
          <Icon.doc width={17} height={17} /> Export my health data
        </Button>
        <Button variant="ghost" onClick={() => require('DOWNLOAD_RECORDS', () => audit('DATA_EXPORTED', 'SUCCESS', 'records'))}>
          Download health records
        </Button>
        <Button variant="danger" onClick={() => require('DELETE_ACCOUNT', () => { audit('ACCOUNT_DELETED'); setDone('In production this would begin a verified deletion workflow.') })}>
          Delete my account
        </Button>

        {done && <Card className="card--quiet"><p className="small dim">{done}</p></Card>}

        <Card className="card--quiet">
          <p className="tiny faint">
            Each of these is a sensitive operation. Being signed in is not enough — you
            re-authenticate first.
          </p>
        </Card>

        <FillIn>
          <strong>To fill in:</strong> POPIA data-subject request workflow, statutory
          response deadline, retention schedule, and what "delete" means for records under
          a legal hold.
        </FillIn>
      </div>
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

        <FillIn>
          <strong>To fill in:</strong> POPIA vs HIPAA applicability analysis, cross-border
          transfer basis if data leaves South Africa, the information officer's details,
          and breach-notification procedure.
        </FillIn>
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
        <FillIn>
          <strong>To fill in:</strong> versioned consent documents, the timestamp and
          version recorded against each acceptance, and the withdrawal audit event.
        </FillIn>
      </div>
    </div>
  )
}
