import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Field, PasswordInput, Icon } from '../components/ui'
import { PhoneShell } from '../components/shell'
import { OtpStep } from './Onboarding'
import { Wordmark } from './Splash'
import {
  checkPassword, completeLogin, consumeSignedOutIntent, mfaRequired,
  refreshAdminFlag, resetPasswordAfterRecovery, useApp,
} from '../lib/app'
import { scorePassword } from '../lib/crypto'
import { useAction } from '../lib/useAction'
import { audit } from '../lib/store'
import { useRealBackend } from '../lib/auth/provider'
import {
  listTotpFactors, sendPasswordReset, signInTotp, signOut as sbSignOut, verifyRecoveryCode,
} from '../lib/auth/supabaseAuth'
import { hydrateFromSupabase } from '../lib/auth/backend'
import { BUILD_LINE } from '../lib/version'

export default function Login() {
  const nav = useNavigate()
  const s = useApp()
  const real = useRealBackend()
  const [stage, setStage] = useState<'credentials' | 'mfa' | 'otp'>('credentials')
  const [email, setEmail] = useState(s.auth?.email ?? '')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [totp, setTotp] = useState('')
  // One action at a time, and the flag always clears - see lib/useAction.
  const { busy, run } = useAction()
  const [restoring, setRestoring] = useState(real)
  // Set the moment the user touches a credential field. A restore that
  // finishes after that must not steer the screen out from under them.
  const typing = useRef(false)

  /*
   * Restoring a persisted Supabase session.
   *
   * Two faults, reported as "if I tap the password field, tap away, come
   * back and type a few letters, it signs me in":
   *
   * 1. The restore ran in the background while the sign-in form was already
   *    interactive. hydrateFromSupabase() is a network call, so it resolved
   *    a second or two later and navigated to /app/home regardless of what
   *    had been typed. The typing was coincidence - the tapping simply used
   *    up the time the request needed. Anything on screen at that moment was
   *    replaced.
   *
   * 2. Worse, the restore never asked for a second factor. A persisted
   *    session is AAL1, so an account with a verified authenticator was
   *    landing on the home screen with no code - the MFA enforcement that
   *    submit() performs was absent from this path entirely. On a shared or
   *    stolen phone that is a straight bypass.
   *
   * Now the form is not shown until the restore has settled, a restored
   * session that owes a factor lands on the MFA step rather than the home
   * screen, and touching either field cancels the navigation.
   */
  useEffect(() => {
    if (!real) { setRestoring(false); return }
    // Consumed exactly once. If the user arrived here by pressing Sign out,
    // do not restore the session they just left - that was the bug where the
    // app silently signed them back in as a PATIENT a few seconds later.
    if (consumeSignedOutIntent()) { setRestoring(false); return }

    let cancelled = false
    hydrateFromSupabase()
      .then(async (h) => {
        if (cancelled || typing.current) { setRestoring(false); return }
        if (!h) { setRestoring(false); return }
        const needs = await mfaRequired()
        if (cancelled || typing.current) { setRestoring(false); return }
        if (needs) {
          audit('MFA_CHALLENGE', 'SUCCESS', 'restored session')
          setStage('mfa')
          setRestoring(false)
          return
        }
        /*
         * Where a restored session is sent.
         *
         * Straight to /app/home used to be the only answer, and for a reviewer
         * that was a dead end: the desk account is made in the dashboard, so its
         * profile has never been through patient onboarding, and the shell's
         * onboarding gate bounced it to the welcome screen. From the login form
         * that looked like "Checking your session..." followed by the same screen
         * it came from, which is exactly how it was reported. An administrator
         * goes to the desk; everybody else goes to the app, where the gate
         * decides whether they have finished setting up.
         */
        const admin = await refreshAdminFlag()
        if (cancelled || typing.current) { setRestoring(false); return }
        nav(admin ? '/admin' : '/app/home', { replace: true })
      })
      .catch(() => setRestoring(false))

    return () => { cancelled = true }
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

  // Nothing interactive until the restore has settled, so the screen cannot
  // change under the user's hands.
  if (restoring) {
    return (
      <PhoneShell experience={exp}>
        <div className="viewport">
          <div className="screen stack gap-16 center" style={{ paddingTop: 120 }}>
            <Wordmark />
            <p className="small faint">Checking your session...</p>
          </div>
        </div>
      </PhoneShell>
    )
  }

  const submit = () => run(async () => {
    setErr('')
    const ok = await checkPassword(email, password)
    if (!ok) { setErr('That email and password do not match.'); return }

    // Ask Supabase whether this session still owes a second factor, rather
    // than trusting a local boolean. A password alone yields an aal1
    // session; an account with a verified TOTP factor needs aal2.
    const needs = await mfaRequired()
    if (!needs) { completeLogin(); nav('/app/home', { replace: true }); return }
    audit('MFA_CHALLENGE')
    setStage('mfa')
  })

  const submitTotp = (code: string) => run(async () => {
    if (code.length !== 6) return
    setErr('')
    const r = await signInTotp(code)
    if (!r.ok) {
      audit('MFA_FAILURE', 'FAILURE', 'AUTHENTICATOR')
      setErr(r.error); setTotp('')
      return
    }
    audit('MFA_SUCCESS', 'SUCCESS', 'AUTHENTICATOR')
    completeLogin()
    nav('/app/home', { replace: true })
  })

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
                <input className="input" type="email" autoCapitalize="off" value={email}
                  onFocus={() => { typing.current = true }}
                  onChange={(e) => { typing.current = true; setEmail(e.target.value) }} />
              </Field>
              <Field label="Password">
                <PasswordInput value={password}
                  onChange={(v) => { typing.current = true; setPassword(v) }}
                  autoComplete="current-password" onEnter={submit} />
              </Field>
              {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}
              <Button disabled={!email || !password || busy} onClick={submit}>
                {busy ? 'Checking…' : 'Continue'}
              </Button>
              <Button variant="quiet" onClick={() => nav('/recover')}>Trouble signing in?</Button>

              {/*
                * A way in for someone who has no account.
                *
                * The screen offered "Trouble signing in?" and a staff entrance, but
                * nothing that led to signup - so a first-time user who landed here
                * by mistake had no route forward except going back through the
                * welcome screen, which most people never see twice. This is the
                * missing door.
                */}
              <Button variant="ghost" onClick={() => nav('/onboarding')}>
                New to Synaptix? Create an account
              </Button>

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

              {/* The running build, on the screen where a stale APK is usually
                  noticed first. Local time with its offset, because a stamp two
                  hours behind the wall clock reads as a stamp that did not
                  update. */}
              <p className="tiny faint center" style={{ marginTop: 2 }}>Synaptix {BUILD_LINE}</p>

              {/* The "Testing this prototype? Reset" card was removed. Every reset
                  affordance is gone from the interface: a shipped app must not offer
                  a button that erases the account from a screen anyone can reach. The
                  /reset route still exists by URL for developers, and is linked from
                  nowhere. */}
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
              /* On the login screen an existing account is the point, and the two
                 exits would be circular, so they are inert here. */
              onSignIn={() => setStage('credentials')}
              onBackToEmail={() => setStage('credentials')}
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

// ── Account recovery (21) ────────────────────────────────────
/*
 * Password recovery, by emailed code.
 *
 * What stood here was a six-stage timeline the user clicked Continue
 * through, followed by a password field that called updateUser on whatever
 * session happened to exist. Nothing was verified and, signed out, there was
 * no session to update, so it could not have worked.
 *
 * The real sequence is:
 *   1. resetPasswordForEmail sends a six-digit code (the Supabase "Reset
 *      Password" template must be {{ .Token }}, not {{ .ConfirmationURL }} -
 *      a link points at the Site URL, which for an APK loading from
 *      https://localhost goes nowhere).
 *   2. verifyOtp type 'recovery' exchanges the code for a session.
 *   3. If the account has a verified authenticator, Supabase refuses to set
 *      a password from that AAL1 session, so a TOTP code is required first.
 *   4. updateUser sets the password; every other session is revoked.
 */
export function Recovery() {
  const nav = useNavigate()
  const s = useApp()
  const real = useRealBackend()

  const [stage, setStage] = useState<'email' | 'code' | 'totp' | 'password'>('email')
  const [email, setEmail] = useState(s.auth?.email ?? '')
  const [code, setCode] = useState('')
  const [totp, setTotp] = useState('')
  const [pw, setPw] = useState('')
  const [note, setNote] = useState('')
  const { busy, run, error, setError } = useAction()
  const strength = scorePassword(pw)

  const sendCode = () => run(async () => {
    if (!email.trim()) return
    setError('')
    const res = await sendPasswordReset(email)
    if (!res.ok) { setError(res.error || 'Could not send that email.'); return }
    setNote('Check your inbox, and your spam folder. The code is six digits and lasts one hour.')
    setStage('code')
  })

  const checkCode = () => run(async () => {
    setError('')
    const res = await verifyRecoveryCode(email, code)
    if (!res.ok) { setError(res.error || 'That code was not accepted.'); return }
    // A verified authenticator blocks a password change from an AAL1 session,
    // and a recovery session is always AAL1.
    const factors = await listTotpFactors().catch(() => [] as string[])
    setNote('')
    setStage(factors.length > 0 ? 'totp' : 'password')
  })

  const checkTotp = () => run(async () => {
    setError('')
    const res = await signInTotp(totp)
    if (!res.ok) { setError(res.error || 'That code was not accepted.'); return }
    setStage('password')
  })

  const setPassword = () => run(async () => {
    setError('')
    try {
      await resetPasswordAfterRecovery(pw)
      nav('/login', { replace: true })
    } catch {
      setError('Could not set that password. Request a new code and try again.')
    }
  })

  const steps: { id: typeof stage; t: string }[] = [
    { id: 'email', t: 'Confirm your email' },
    { id: 'code', t: 'Enter the emailed code' },
    { id: 'totp', t: 'Authenticator check' },
    { id: 'password', t: 'Set a new password' },
  ]
  const shown = steps.filter((x) => x.id !== 'totp' || stage === 'totp')
  const at = shown.findIndex((x) => x.id === stage)

  return (
    <PhoneShell experience={s.identity?.experience ?? 'PATIENT'}>
      <div className="viewport"><div className="screen">
        <div className="navbar">
          <button className="iconbtn" onClick={() => nav(-1)}><Icon.back width={19} height={19} /></button>
          <div className="grow strong" style={{ fontSize: 16 }}>Account recovery</div>
        </div>
        <div className="stack gap-20">
          <Card className="card--quiet">
            <p className="small dim">
              Losing your phone must not become a way around multi-factor authentication.
              Recovery is a sequence, not a shortcut.
            </p>
          </Card>

          <div className="timeline">
            {shown.map((st, k) => (
              <div className="tl" key={st.id}>
                <div className="tl__rail">
                  <span className="tl__node" data-state={k < at ? 'done' : k === at ? 'active' : 'idle'} />
                  {k < shown.length - 1 && <span className="tl__line" />}
                </div>
                <div className="tl__body">
                  <div className="small strong" style={{ opacity: k <= at ? 1 : .5 }}>{st.t}</div>
                </div>
              </div>
            ))}
          </div>

          {!real && (
            <Card className="card--quiet">
              <div className="tiny" style={{ color: 'var(--watch)' }}>
                Demo mode. Set VITE_AUTH_MODE=supabase to exercise the real recovery flow.
              </div>
            </Card>
          )}

          {stage === 'email' && (
            <div className="stack gap-16">
              <Field label="Email on the account">
                <input className="input" type="email" inputMode="email" autoComplete="email"
                  value={email} onChange={(e) => { setEmail(e.target.value); setError('') }}
                  placeholder="you@example.com" />
              </Field>
              <Button disabled={!email.trim() || busy} onClick={() => void sendCode()}>
                {busy ? 'Sending...' : 'Email me a recovery code'}
              </Button>
            </div>
          )}

          {stage === 'code' && (
            <div className="stack gap-16">
              <Field label="Six-digit code from the email">
                {/* maxLength 12 then stripped: pasted codes often carry a space. */}
                <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={12}
                  value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError('') }}
                  placeholder="123456" />
              </Field>
              <Button disabled={code.length !== 6 || busy} onClick={() => void checkCode()}>
                {busy ? 'Checking...' : 'Verify code'}
              </Button>
              <Button variant="quiet" disabled={busy} onClick={() => void sendCode()}>Send another code</Button>
            </div>
          )}

          {stage === 'totp' && (
            <div className="stack gap-16">
              <p className="small dim">
                This account has an authenticator app. Supabase will not accept a new
                password until the session is raised to AAL2, so enter a current code.
              </p>
              <Field label="Code from your authenticator app">
                <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={12}
                  value={totp} onChange={(e) => { setTotp(e.target.value.replace(/\D/g, '').slice(0, 6)); setError('') }}
                  placeholder="123456" />
              </Field>
              <Button disabled={totp.length !== 6 || busy} onClick={() => void checkTotp()}>
                {busy ? 'Checking...' : 'Continue'}
              </Button>
            </div>
          )}

          {stage === 'password' && (
            <div className="stack gap-16">
              <div>
                <div className="eyebrow">Set a new password</div>
                <p className="tiny faint mt-4">Signs out every device, including this one.</p>
              </div>

              <Field label="New password">
                <PasswordInput value={pw} onChange={(v) => { setPw(v); setError('') }}
                  autoComplete="new-password" placeholder="At least 12 characters" />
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
                  {strength.failures.map((f) => <div key={f} className="tiny faint">- {f}</div>)}
                </div>
              )}

              <Button disabled={!strength.acceptable || busy} onClick={() => void setPassword()}>
                {busy ? 'Updating...' : 'Set password and sign in'}
              </Button>
            </div>
          )}

          {note && <p className="tiny faint">{note}</p>}
          {error && <p className="small" style={{ color: 'var(--urgent)' }}>{error}</p>}

          <Button variant="quiet" onClick={() => nav('/login')}>Cancel</Button>
        </div>
      </div></div>
    </PhoneShell>
  )
}
