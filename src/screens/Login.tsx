import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Field, Icon, FillIn } from '../components/ui'
import { PhoneShell } from '../components/shell'
import { OtpStep } from './Onboarding'
import { Wordmark } from './Splash'
import {
  checkPassword, completeLogin, consumeSignedOutIntent, mfaRequired,
  refreshAdminFlag, resetPasswordAfterRecovery, useApp,
} from '../lib/app'
import { scorePassword } from '../lib/crypto'
import { audit } from '../lib/store'
import { useRealBackend } from '../lib/auth/provider'
import { signInTotp, signOut as sbSignOut } from '../lib/auth/supabaseAuth'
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
  const [totp, setTotp] = useState('')

  // Restore any persisted Supabase session so returning users land signed-in.
  //
  // Skipped while a sign-out is in flight: this effect used to race
  // logout() and win, finding the not-yet-revoked session and signing the
  // user back in as a PATIENT. Also skipped when the user arrived here by
  // pressing Sign out, which is what `deliberate` detects - landing on
  // /login on purpose should never bounce straight back into the app.
  useEffect(() => {
    if (!real) return
    // Consumed exactly once. If the user arrived here by pressing Sign out,
    // do not restore the session they just left - that was the bug where the
    // app silently signed them back in as a PATIENT a few seconds later.
    if (consumeSignedOutIntent()) return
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

  const exp = s.identity?.experience ?? 'PATIENT'

  const submit = async () => {
    setBusy(true); setErr('')
    const ok = await checkPassword(email, password)
    if (!ok) { setBusy(false); setErr('That email and password do not match.'); return }

    // Ask Supabase whether this session still owes a second factor, rather
    // than trusting a local boolean. A password alone yields an aal1
    // session; an account with a verified TOTP factor needs aal2.
    const needs = await mfaRequired()
    setBusy(false)
    if (!needs) { completeLogin(); nav('/app/home', { replace: true }); return }
    audit('MFA_CHALLENGE')
    setStage('mfa')
  }

  const submitTotp = async (code: string) => {
    if (code.length !== 6 || busy) return
    setBusy(true); setErr('')
    const r = await signInTotp(code)
    setBusy(false)
    if (!r.ok) {
      audit('MFA_FAILURE', 'FAILURE', 'AUTHENTICATOR')
      setErr(r.error); setTotp('')
      return
    }
    audit('MFA_SUCCESS', 'SUCCESS', 'AUTHENTICATOR')
    completeLogin()
    nav('/app/home', { replace: true })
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
              {/* A "Sign in with passkey" button stood here. It called
                  completeLogin() directly - no credential, no challenge, no
                  server check - so it was an unauthenticated way into any
                  account that had the local passkeyRegistered flag set.
                  Removed with the rest of the passkey stub in v2.7.0. */}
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

              {/* Staff entry point. The review desk is a separate console
                  with its own sign-in, not a tab inside the app - a reviewer
                  is a different job, not a trainee with extra buttons. */}
              <Card className="card--quiet">
                <div className="row between gap-12">
                  <div className="grow">
                    <div className="tiny strong">Synaptix staff</div>
                    <div className="tiny faint mt-4">
                      Verification review desk.
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => nav('/admin')}>
                    <Icon.shield width={14} height={14} /> Admin
                  </Button>
                </div>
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
              {/* This step used to be theatre: pressing "Authenticator app"
                  called completeLogin() without asking for anything. A code
                  is now required, and it is verified by Supabase, which
                  raises the session to aal2. Getting it wrong does not let
                  you in. */}
              <div className="stack gap-8">
                <label className="tiny faint" htmlFor="totp">6-digit code from your authenticator app</label>
                <input id="totp" className="input mono" inputMode="numeric" autoFocus
                  autoComplete="one-time-code" maxLength={12} placeholder="000000"
                  value={totp}
                  style={{ letterSpacing: 6, textAlign: 'center', fontSize: 20 }}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '').slice(0, 6)
                    setErr(''); setTotp(v)
                    if (v.length === 6) void submitTotp(v)
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && submitTotp(totp)} />
              </div>

              {err && <div className="tiny center" style={{ color: 'var(--urgent)' }}>{err}</div>}

              <Button disabled={totp.length !== 6 || busy} onClick={() => submitTotp(totp)}>
                {busy ? 'Verifying...' : 'Verify'}
              </Button>

              <Button variant="quiet" onClick={async () => {
                await sbSignOut().catch(() => {})
                setStage('credentials'); setTotp(''); setErr('')
              }}>
                Use a different account
              </Button>

              <p className="tiny faint center">
                Lost your authenticator? Recovery needs a Synaptix administrator -
                there is no self-service bypass, because one would defeat the factor.
              </p>
            </div>
          )}

          {stage === 'otp' && (
            <OtpStep channel="EMAIL" destination={s.auth?.email ?? ''} title="Enter your code"
              onNext={async () => {
                // An emailed code is a sign-in, not a second factor. If the
                // account has TOTP enrolled, Supabase still owes aal2, so
                // route to the authenticator step rather than straight in.
                if (await mfaRequired()) { setStage('mfa'); return }
                completeLogin()
                nav('/app/home', { replace: true })
              }} />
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
