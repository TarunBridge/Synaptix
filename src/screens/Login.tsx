import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Field, Icon, FillIn } from '../components/ui'
import { PhoneShell } from '../components/shell'
import { OtpStep } from './Onboarding'
import { Wordmark } from './Splash'
import { checkPassword, completeLogin, useApp } from '../lib/app'
import { audit } from '../lib/store'

export default function Login() {
  const nav = useNavigate()
  const s = useApp()
  const [stage, setStage] = useState<'credentials' | 'mfa' | 'otp'>('credentials')
  const [email, setEmail] = useState(s.auth?.email ?? '')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  if (!s.auth) {
    return (
      <PhoneShell experience="PATIENT">
        <div className="viewport"><div className="screen stack gap-20" style={{ paddingTop: 80 }}>
          <h1>No account on this device</h1>
          <p className="dim small">Create one to explore SYNAPTIX.</p>
          <Button onClick={() => nav('/onboarding')}>Create account</Button>
        </div></div>
      </PhoneShell>
    )
  }

  const preferred = s.auth.mfa.preferred
  const exp = s.identity?.experience ?? 'PATIENT'

  const submit = async () => {
    setBusy(true); setErr('')
    const ok = await checkPassword(email, password)
    setBusy(false)
    if (!ok) { setErr('That email and password do not match.'); return }
    audit('MFA_CHALLENGE')
    if (!s.auth?.mfa.enabled) { completeLogin(); nav('/app/home', { replace: true }); return }
    setStage('mfa')
  }

  return (
    <PhoneShell experience={exp}>
      <div className="viewport">
        <div className="screen">
          {stage === 'credentials' && (
            <div className="stack gap-20" style={{ paddingTop: 34 }}>
              <Wordmark />
              <div className="center mt-16">
                <h1 style={{ color: 'var(--accent-strong)' }}>Welcome Back</h1>
                <p className="dim small mt-8">Sign in to continue</p>
              </div>
              {s.auth.passkeyRegistered && (
                <>
                  <Button onClick={() => { audit('MFA_SUCCESS', 'SUCCESS', 'passkey'); completeLogin(); nav('/app/home', { replace: true }) }}>
                    <Icon.key width={17} height={17} /> Sign in with passkey
                  </Button>
                  <div className="row gap-12"><div className="grow" style={{ height: 1, background: 'var(--line)' }} /><span className="tiny faint">or</span><div className="grow" style={{ height: 1, background: 'var(--line)' }} /></div>
                </>
              )}
              <Field label="Email">
                <input className="input" type="email" autoCapitalize="off" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Password">
                <input className="input" type="password" value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && submit()} />
              </Field>
              {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}
              <Button disabled={!email || !password || busy} onClick={submit}>
                {busy ? 'Checking…' : 'Continue'}
              </Button>
              <Button variant="quiet" onClick={() => nav('/recover')}>Trouble signing in?</Button>
            </div>
          )}

          {stage === 'mfa' && (
            <div className="stack gap-20" style={{ paddingTop: 48 }}>
              <div>
                <h1>Verify it&rsquo;s you</h1>
                <p className="dim small mt-8">Your password was correct. One more step.</p>
              </div>
              <div className="stack gap-10">
                {s.auth.mfa.methods.map((m) => {
                  const meta = {
                    PASSKEY: { label: 'Use your passkey', icon: 'key' as const },
                    AUTHENTICATOR: { label: 'Authenticator app', icon: 'shield' as const },
                    EMAIL_OTP: { label: 'Email me a code', icon: 'doc' as const },
                    SMS_OTP: { label: 'SMS me a code', icon: 'device' as const },
                  }[m]
                  const I = Icon[meta.icon]
                  return (
                    <button key={m} className="chip chip--block" style={{ padding: 15 }}
                      onClick={() => {
                        if (m === 'EMAIL_OTP' || m === 'SMS_OTP') setStage('otp')
                        else { audit('MFA_SUCCESS', 'SUCCESS', m); completeLogin(); nav('/app/home', { replace: true }) }
                      }}>
                      <span className="listrow__icon"><I width={17} height={17} /></span>
                      <span className="grow strong" style={{ color: 'var(--text)', fontSize: 14.5 }}>{meta.label}</span>
                      {m === preferred && <span className="badge badge--accent">Preferred</span>}
                    </button>
                  )
                })}
              </div>
              <FillIn>
                <strong>To fill in:</strong> WebAuthn relying-party ID and origin, plus the
                TOTP issuer name shown inside authenticator apps.
              </FillIn>
            </div>
          )}

          {stage === 'otp' && (
            <OtpStep channel="EMAIL" destination={s.auth.email} title="Enter your code"
              onNext={() => { completeLogin(); nav('/app/home', { replace: true }) }} />
          )}
        </div>
      </div>
    </PhoneShell>
  )
}

// ── Account recovery (§21) ───────────────────────────────────
export function Recovery() {
  const nav = useNavigate()
  const s = useApp()
  const [i, setI] = useState(0)
  const isPro = (s.identity?.role ?? 'PATIENT') !== 'PATIENT'

  const stages = [
    { t: 'Verify your identity', b: 'Confirm the email on the account and answer the security challenge.' },
    { t: 'Use a recovery factor', b: 'A saved recovery code, or a second registered device.' },
    ...(isPro ? [{ t: 'Additional verification', b: 'Verified professionals require an extra identity check before authentication factors change.' }] : []),
    { t: 'Security review', b: 'Unusual recovery attempts are held for manual review.' },
    { t: 'Reset authentication', b: 'Set a new password and re-register your factors.' },
    { t: 'Revoke old sessions', b: 'Every existing session is signed out.' },
  ]

  return (
    <PhoneShell experience={s.identity?.experience ?? 'PATIENT'}>
      <div className="viewport"><div className="screen">
        <div className="navbar"><button className="iconbtn" onClick={() => nav(-1)}><Icon.back width={19} height={19} /></button><div className="grow strong" style={{ fontSize: 16 }}>Account recovery</div></div>
        <div className="stack gap-20">
          <Card className="card--quiet">
            <p className="small dim">
              Losing your phone must not become a way around multi-factor authentication.
              Recovery is a sequence, not a shortcut.
            </p>
          </Card>
          <div className="timeline">
            {stages.map((st, k) => (
              <div className="tl" key={st.t}>
                <div className="tl__rail">
                  <span className="tl__node" data-state={k < i ? 'done' : k === i ? 'active' : 'idle'} />
                  {k < stages.length - 1 && <span className="tl__line" />}
                </div>
                <div className="tl__body">
                  <div className="small strong" style={{ opacity: k <= i ? 1 : .5 }}>{st.t}</div>
                  <div className="tiny faint mt-4">{st.b}</div>
                </div>
              </div>
            ))}
          </div>
          {i < stages.length - 1
            ? <Button onClick={() => setI(i + 1)}>Continue</Button>
            : <Button onClick={() => nav('/login')}>Back to sign in</Button>}
          <FillIn>
            <strong>To fill in:</strong> the recovery SLA, who staffs the manual security
            review, and the fraud thresholds that force a recovery attempt into review.
          </FillIn>
        </div>
      </div></div>
    </PhoneShell>
  )
}
