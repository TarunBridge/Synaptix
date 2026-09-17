import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Field, Icon, FillIn } from '../components/ui'
import { PhoneShell } from '../components/shell'
import { OtpStep } from './Onboarding'
import { Wordmark } from './Splash'
import {
  checkPassword, completeLogin, isSigningOut, refreshAdminFlag,
  resetPasswordAfterRecovery, useApp,
} from '../lib/app'
import { scorePassword } from '../lib/crypto'
import { audit } from '../lib/store'
import { useRealBackend } from '../lib/auth/provider'
import { hydrateFromSupabase } from '../lib/auth/backend'

export default function Login() {
  const nav = useNavigate()
  const s = useApp()
  const real = useRealBackend()
  const [stage, setStage] = useState<'credentials' | 'mfa' | 'otp'>('credentials')
  const [email, setEmail] = useState(s.auth?.email ?? '')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [adminHint, setAdminHint] = useState(false)

  // Restore any persisted Supabase session so returning users land signed-in.
  //
  // Skipped while a sign-out is in flight: this effect used to race
  // logout() and win, finding the not-yet-revoked session and signing the
  // user back in as a PATIENT. Also skipped when the user arrived here by
  // pressing Sign out, which is what `deliberate` detects - landing on
  // /login on purpose should never bounce straight back into the app.
  useEffect(() => {
    if (!real) return
    if (isSigningOut()) return
    const deliberate = !s.authenticated && !!s.identity
    if (deliberate) return
    hydrateFromSupabase().then((h) => {
      if (h) { void refreshAdminFlag(); nav('/app/home', { replace: true }) }
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [real])

  // In demo (prototype) mode a local account must exist to log in.
  if (!real && !s.auth) {
    return (
      <PhoneShell experience="PATIENT">
        <div className="viewport">
          <div className="screen stack gap-24 center" style={{ paddingTop: 90 }}>
            <Wordmark />
            <div className="stack gap-10">
              <h1>No account on this device</h1>
              <p className="dim small">Create one to explore Synaptix.</p>
            </div>
            <Button onClick={() => nav('/onboarding')}>Create account</Button>
          </div>
        </div>
      </PhoneShell>
    )
  }

  const preferred = s.auth?.mfa.preferred ?? null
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
              {s.auth?.passkeyRegistered && (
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

              {/* Reviewer entry point.
                  The review desk is normally a tab inside the app, which means
                  reaching it requires signing in first. For a demo - and for a
                  reviewer who has no reason to hold a trainee account - that is
                  an awkward detour, so it is surfaced here too.

                  This grants nothing. It signs in through exactly the same
                  password flow; the account either appears in identity.admins
                  or it does not, and that check happens server-side. A
                  non-reviewer who signs in here lands on their normal home
                  screen with no Review tab. */}
              <Card className="card--quiet">
                <div className="row between gap-12">
                  <div className="grow">
                    <div className="tiny strong">Reviewer sign-in</div>
                    <div className="tiny faint mt-4">
                      Verification desk for Synaptix staff.
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setAdminHint(true)}>
                    <Icon.shield width={14} height={14} /> Review desk
                  </Button>
                </div>
                {adminHint && (
                  <p className="tiny faint mt-12">
                    Sign in above with a reviewer account. The Review tab appears
                    automatically once the server confirms desk membership - there
                    is no separate password.
                  </p>
                )}
              </Card>

              {/* Prototype escape hatch. Without this, forgetting the password
                  during testing locks you out with no way back — reset lives
                  behind auth. Remove alongside the /reset route. */}
              <Card className="card--quiet">
                <div className="row between gap-12">
                  <div className="grow">
                    <div className="tiny strong">Testing this prototype?</div>
                    <div className="tiny faint mt-4">
                      Clear the demo account and start over from onboarding.
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => nav('/reset')}>Reset</Button>
                </div>
              </Card>
            </div>
          )}

          {stage === 'mfa' && (
            <div className="stack gap-20" style={{ paddingTop: 48 }}>
              <div>
                <h1>Verify it&rsquo;s you</h1>
                <p className="dim small mt-8">Your password was correct. One more step.</p>
              </div>
              <div className="stack gap-10">
                {(s.auth?.mfa.methods ?? []).map((m) => {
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
            <OtpStep channel="EMAIL" destination={s.auth?.email ?? ''} title="Enter your code"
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
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const strength = scorePassword(pw)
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
          {i < stages.length - 1 ? (
            <Button onClick={() => setI(i + 1)}>Continue</Button>
          ) : (
            <div className="stack gap-16">
              <div>
                <div className="eyebrow">Set a new password</div>
                <p className="tiny faint mt-4">
                  Signs out every device, including this one.
                </p>
              </div>

              <Field label="New password">
                <div style={{ position: 'relative' }}>
                  <input className="input" type={show ? 'text' : 'password'} value={pw}
                    autoComplete="new-password" style={{ paddingRight: 62 }}
                    onChange={(e) => setPw(e.target.value)} />
                  <button className="btn btn--quiet btn--sm" style={{ position: 'absolute', right: 6, top: 6 }}
                    onClick={() => setShow((v) => !v)}>{show ? 'Hide' : 'Show'}</button>
                </div>
              </Field>

              {pw && (
                <div className="stack gap-8">
                  <div className="row between">
                    <span className="tiny faint">Strength</span>
                    <span className="tiny strong" style={{
                      color: strength.score >= 3 ? 'var(--good)' : strength.score >= 2 ? 'var(--watch)' : 'var(--urgent)',
                    }}>{strength.label}</span>
                  </div>
                  <div className="blocks">{[0, 1, 2, 3].map((n) => <span key={n} data-on={n < strength.score} />)}</div>
                  {strength.failures.map((f) => <div key={f} className="tiny faint">· {f}</div>)}
                </div>
              )}

              <Button
                disabled={strength.score < 3 || busy}
                onClick={async () => {
                  setBusy(true)
                  await resetPasswordAfterRecovery(pw)
                  setBusy(false)
                  nav('/login', { replace: true })
                }}
              >
                {busy ? 'Updating…' : 'Set password and sign in'}
              </Button>
              <Button variant="quiet" onClick={() => nav('/login')}>Cancel</Button>
            </div>
          )}
          <FillIn>
            <strong>To fill in:</strong> the recovery SLA, who staffs the manual security
            review, and the fraud thresholds that force a recovery attempt into review.
            The steps above are illustrative — in production none of them may be skipped
            before the password is reset.
          </FillIn>
        </div>
      </div></div>
    </PhoneShell>
  )
}
