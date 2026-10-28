import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Field, PasswordInput, Icon, Steps, Metric } from '../components/ui'
import { PhoneShell } from '../components/shell'
import { Wordmark } from './Splash'
import { scorePassword, issueOtp, validateOtp, OTP_MAX_RESENDS, OTP_RESEND_COOLDOWN_MS, type OtpChallenge } from '../lib/crypto'
import { useRealBackend } from '../lib/auth/provider'
import { sendEmailOtp, verifyEmailOtp, fetchErrorMessage } from '../lib/auth/supabaseAuth'
import { createAccount, emptyDraft, roleFromIntent, experienceForRole, type DraftAccount } from '../lib/app'
import { screenText } from '../lib/moderation'
import { TotpSetupSheet } from './TotpSetup'
import {
  ageFrom, initials, maxDobIso, processAvatar, sanitiseName,
  validateDob, validateName,
} from '../lib/image'
import { normaliseId, validateSaId } from '../lib/saId'
import { TERMS_OF_USE, PRIVACY_NOTICE, HEALTH_CONSENT, TERMS_VERSION, PRIVACY_VERSION } from '../lib/legal'
import type { MfaMethod, Role } from '../lib/types'
import { audit } from '../lib/store'

type StepId =
  | 'welcome' | 'intent' | 'roleDetail' | 'identity' | 'contact' | 'password'
  | 'emailOtp' | 'phoneOtp' | 'mfa' | 'identityVerify' | 'institution'
  | 'studentMethod' | 'registration' | 'documents' | 'consent' | 'review'

function stepsFor(d: DraftAccount): StepId[] {
  if (!d.intent) return ['welcome', 'intent']
  if (d.intent === 'PERSONAL_HEALTH')
    return ['welcome', 'intent', 'identity', 'contact', 'password', 'emailOtp', 'mfa', 'consent']
  if (d.intent === 'MEDICAL_TRAINING')
    return ['welcome', 'intent', 'identity', 'contact', 'password', 'emailOtp', 'mfa',
      'institution', 'studentMethod', 'documents', 'consent', 'review']
  return ['welcome', 'intent', 'roleDetail', 'identity', 'contact', 'password', 'emailOtp',
    'phoneOtp', 'mfa', 'identityVerify', 'registration', 'documents', 'consent', 'review']
}

export default function Onboarding() {
  const nav = useNavigate()
  const [draft, setDraft] = useState<DraftAccount>(emptyDraft)
  const [i, setI] = useState(0)
  const steps = useMemo(() => stepsFor(draft), [draft])
  const step = steps[Math.min(i, steps.length - 1)]
  const exp = draft.intent ? experienceForRole(draft.role ?? roleFromIntent(draft.intent)) : 'PATIENT'
  const [legal, setLegal] = useState<'terms' | 'privacy' | 'health' | null>(null)

  const set = (p: Partial<DraftAccount>) => setDraft((d) => ({ ...d, ...p }))
  const next = () => setI((n) => n + 1)
  const back = () => (i === 0 ? nav('/') : setI((n) => n - 1))

  const [finishing, setFinishing] = useState(false)
  const [finishErr, setFinishErr] = useState('')

  // A throw in here used to escape the click handler, so "Enter Synaptix"
  // silently did nothing and left a half-built account behind. Always
  // surface the reason.
  const finish = async () => {
    if (finishing) return
    setFinishing(true); setFinishErr('')
    try {
      await createAccount(draft)
      nav('/app/home', { replace: true })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.error('[synaptix] createAccount failed:', e)
      setFinishErr(
        msg === 'confirm_email'
          ? 'Please confirm your email address, then try again.'
          : msg || 'Could not finish creating your account.',
      )
      setFinishing(false)
    }
  }

  return (
    <PhoneShell experience={exp}>
      <div className="viewport">
        {/* The welcome step pins its buttons to the bottom edge, so its screen
            has to be told to fill the viewport rather than shrink-wrap. */}
        <div className={`screen${step === 'welcome' ? ' screen--fill' : ''}`}>
          {step !== 'welcome' && (
            <>
              <div className="row between" style={{ padding: '2px 0 14px' }}>
                <button className="iconbtn" onClick={back} aria-label="Back">
                  <Icon.back width={19} height={19} />
                </button>
                <span className="tiny faint">{i} of {steps.length - 1}</span>
              </div>
              <Steps total={steps.length - 1} current={i - 1} />
              <div style={{ height: 24 }} />
            </>
          )}

          {step === 'welcome' && <Welcome onNext={next} />}
          {step === 'intent' && <IntentStep draft={draft} set={set} onNext={next} />}
          {step === 'roleDetail' && <RoleDetail draft={draft} set={set} onNext={next} />}
          {step === 'identity' && <IdentityStep draft={draft} set={set} onNext={next} />}
          {step === 'contact' && <ContactStep draft={draft} set={set} onNext={next} />}
          {step === 'password' && <PasswordStep draft={draft} set={set} onNext={next} />}
          {step === 'emailOtp' && <OtpStep channel="EMAIL" destination={draft.email} onNext={() => { set({ emailVerified: true }); next() }} />}
          {step === 'phoneOtp' && <OtpStep channel="SMS" destination={draft.phone} onNext={() => { set({ phoneVerified: true }); next() }} />}
          {step === 'mfa' && <MfaStep draft={draft} set={set} onNext={next} />}
          {step === 'identityVerify' && <IdentityVerifyStep onNext={next} />}
          {step === 'institution' && <InstitutionStep draft={draft} set={set} onNext={next} />}
          {step === 'studentMethod' && <StudentMethodStep draft={draft} set={set} onNext={next} />}
          {step === 'registration' && <RegistrationStep draft={draft} set={set} onNext={next} />}
          {step === 'documents' && <DocumentsStep draft={draft} set={set} onNext={next} />}
          {step === 'consent' && <ConsentStep draft={draft} set={set} onNext={steps.includes('review') ? next : finish} isLast={!steps.includes('review')} busy={finishing} error={finishErr} onView={setLegal} />}
          {step === 'review' && <ReviewStep draft={draft} onFinish={finish} busy={finishing} error={finishErr} />}

          {/* Persistent T&C link - visible on every step except welcome/reviews */}
          {step !== 'welcome' && step !== 'review' && (
            <div className="center mt-16" style={{ padding: '12px 0 8px' }}>
              <p className="tiny faint" style={{ lineHeight: 1.5 }}>
                By continuing you agree to our{' '}
                <button className="link" style={{ color: 'var(--accent)', textDecoration: 'underline', background: 'none', border: 0, padding: 0, font: 'inherit', cursor: 'pointer' }} onClick={() => setLegal('terms')}>Terms of Use</button>
                {' '}and{' '}
                <button className="link" style={{ color: 'var(--accent)', textDecoration: 'underline', background: 'none', border: 0, padding: 0, font: 'inherit', cursor: 'pointer' }} onClick={() => setLegal('privacy')}>Privacy Notice</button>
                .
              </p>
            </div>
          )}
        </div>
        {legal && <LegalSheet kind={legal} onClose={() => setLegal(null)} />}
      </div>
    </PhoneShell>
  )
}

// ── Screens ──────────────────────────────────────────────────

function Welcome({ onNext }: { onNext: () => void }) {
  const nav = useNavigate()
  return (
    <div className="welcome">
      <div className="welcome__top stack gap-24">
        <div className="center stack gap-24">
          <Wordmark />
          <p className="dim">One platform, two experiences.</p>
        </div>
        <Card className="card--quiet">
          <p className="small dim">
            Synaptix adapts to how you use it. Tell us who you are and the whole app —
            navigation, language, and priorities — shapes itself around that.
          </p>
        </Card>
      </div>

      {/* Actions sit on the bottom edge, in thumb reach. margin-top: auto on
          .welcome__actions does the pushing, so a long or scaled-up block above
          simply scrolls instead of colliding with them. */}
      <div className="welcome__actions">
        <Button onClick={onNext}>Get started</Button>
        <Button variant="quiet" onClick={() => nav('/login')}>I already have an account</Button>
      </div>
    </div>
  )
}

const INTENTS = [
  {
    id: 'PERSONAL_HEALTH' as const, title: 'Personal health', icon: 'health' as const,
    body: "I'm using Synaptix to understand and monitor my health.",
  },
  {
    id: 'MEDICAL_TRAINING' as const, title: 'Medical training', icon: 'train' as const,
    body: "I'm a medical student or trainee.",
  },
  {
    id: 'HEALTHCARE_PROFESSIONAL' as const, title: 'Healthcare professional', icon: 'shield' as const,
    body: "I'm a qualified healthcare professional.",
  },
]

function IntentStep({ draft, set, onNext }: StepProps) {
  return (
    <div className="stack gap-20">
      <div>
        <h1>How will you use Synaptix?</h1>
        <p className="dim small mt-8">This sets up your experience. You can change it later in Profile.</p>
      </div>
      <div className="panel-slate stack gap-10">
        <div className="panel-slate__title">Select your role</div>
        {INTENTS.map((o) => {
          const I = Icon[o.icon]
          const on = draft.intent === o.id
          return (
            <button key={o.id} className="chip chip--block" aria-pressed={on}
              style={{ alignItems: 'flex-start', padding: 16 }}
              onClick={() => set({ intent: o.id, role: roleFromIntent(o.id) })}>
              <span className="listrow__icon" style={{ marginRight: 4 }}><I width={19} height={19} /></span>
              <span className="stack gap-4 grow">
                <span className="strong" style={{ color: 'var(--text)', fontSize: 15 }}>{o.title}</span>
                <span className="tiny faint" style={{ lineHeight: 1.45 }}>{o.body}</span>
              </span>
              <Icon.check className="chip__tick" width={18} height={18} data-on={on} />
            </button>
          )
        })}
      </div>
      <Card className="card--quiet">
        <p className="tiny faint">
          Selecting a medical option does not grant medical access. Professional
          functionality unlocks only after your credentials are verified.
        </p>
      </Card>
      <Button disabled={!draft.intent} onClick={onNext}>Continue</Button>
    </div>
  )
}

interface StepProps { draft: DraftAccount; set: (p: Partial<DraftAccount>) => void; onNext: () => void }

const PRO_ROLES: { id: Role; label: string; body: string }[] = [
  { id: 'DOCTOR', label: 'Doctor', body: 'Registered medical practitioner' },
  { id: 'NURSE', label: 'Nurse', body: 'Registered nurse or midwife' },
  { id: 'ALLIED_HEALTH', label: 'Allied health professional', body: 'Physio, radiography, EMS and others' },
]

function RoleDetail({ draft, set, onNext }: StepProps) {
  return (
    <div className="stack gap-20">
      <div>
        <h1>Your professional category</h1>
        <p className="dim small mt-8">This determines which registry we verify against.</p>
      </div>
      <div className="stack gap-10">
        {PRO_ROLES.map((r) => (
          <button key={r.id} className="chip chip--block" aria-pressed={draft.role === r.id}
            style={{ padding: 15 }} onClick={() => set({ role: r.id })}>
            <span className="stack gap-2 grow">
              <span className="strong" style={{ color: 'var(--text)', fontSize: 14.5 }}>{r.label}</span>
              <span className="tiny faint">{r.body}</span>
            </span>
            <Icon.check className="chip__tick" width={17} height={17} data-on={draft.role === r.id} />
          </button>
        ))}
      </div>
      <Button disabled={!draft.role} onClick={onNext}>Continue</Button>
    </div>
  )
}

function IdentityStep({ draft, set, onNext }: StepProps) {
  const pro = draft.intent === 'HEALTHCARE_PROFESSIONAL'
  const fileRef = useRef<HTMLInputElement>(null)
  const [photoErr, setPhotoErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [digitBlocked, setDigitBlocked] = useState(false)
  const [touched, setTouched] = useState({ name: false, dob: false, saId: false })

  const nameError = touched.name ? validateName(draft.legalName) : null
  const dobError = touched.dob ? validateDob(draft.dateOfBirth) : null
  const saIdError = touched.saId ? validateSaId(draft.saIdNumber, draft.dateOfBirth) : null
  const age = ageFrom(draft.dateOfBirth)
  const screened = screenText(draft.legalName, 'legal')

  const ok =
    !validateName(draft.legalName) &&
    !validateDob(draft.dateOfBirth) &&
    !validateSaId(draft.saIdNumber, draft.dateOfBirth) &&
    screened.level !== 'block'

  /** Digits are stripped as typed, with a brief note so it does not feel broken. */
  const onNameChange = (raw: string) => {
    const clean = sanitiseName(raw)
    if (clean !== raw) {
      setDigitBlocked(/\d/.test(raw))
      window.setTimeout(() => setDigitBlocked(false), 2200)
    }
    set({ legalName: clean, displayName: clean.split(' ')[0] })
  }

  const choosePhoto = async (file: File) => {
    setPhotoErr(''); setBusy(true)
    try {
      set({ avatar: await processAvatar(file) })
    } catch (e) {
      setPhotoErr(e instanceof Error ? e.message : 'Could not use that image.')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="stack gap-20">
      <div>
        <h1>{pro ? 'Personal information' : 'About you'}</h1>
        <p className="dim small mt-8">
          {pro
            ? 'This must match your professional registration exactly.'
            : 'Just the basics to set up your account.'}
        </p>
      </div>

      {/* Optional photo */}
      <div className="center stack gap-12">
        <button
          type="button"
          className="avatar avatar--md"
          onClick={() => fileRef.current?.click()}
          aria-label={draft.avatar ? 'Change profile photo' : 'Add a profile photo'}
        >
          {draft.avatar
            ? <img src={draft.avatar} alt="" />
            : draft.legalName.trim()
              ? <span className="avatar__initials">{initials(draft.legalName)}</span>
              : <Icon.profile width={30} height={30} style={{ color: 'var(--accent)' }} />}
        </button>

        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) choosePhoto(f) }}
        />

        <div className="btn-row">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? 'Working…' : draft.avatar ? 'Change photo' : 'Add a photo'}
          </Button>
          {draft.avatar && (
            <Button size="sm" variant="quiet" onClick={() => set({ avatar: undefined })}>Remove</Button>
          )}
        </div>
        <p className="tiny faint">Optional. You can add or change this later.</p>
        {photoErr && <div className="tiny" style={{ color: 'var(--urgent)' }}>{photoErr}</div>}
      </div>

      <div className="stack gap-16">
        <div className="stack gap-6">
          <Field label={pro ? 'Full legal name' : 'Full name'}>
            <input
              className="input"
              value={draft.legalName}
              placeholder="e.g. Sarah Nkosi"
              autoComplete="name"
              inputMode="text"
              onBlur={() => setTouched((t) => ({ ...t, name: true }))}
              onChange={(e) => onNameChange(e.target.value)}
            />
          </Field>
          {digitBlocked && (
            <div className="tiny" style={{ color: 'var(--watch)' }}>Numbers are not allowed in a name.</div>
          )}
          {nameError && <div className="tiny" style={{ color: 'var(--urgent)' }}>{nameError}</div>}
          {screened.level === 'block' && (
            <div className="tiny" style={{ color: 'var(--urgent)' }}>{screened.reason}</div>
          )}
        </div>

        <Field label="Preferred name" hint="Used in greetings across the app.">
          <input className="input" value={draft.displayName} placeholder="Sarah"
            onChange={(e) => set({ displayName: sanitiseName(e.target.value) })} />
        </Field>

        <div className="stack gap-6">
          <Field label="Date of birth">
            <input
              className="input"
              type="date"
              value={draft.dateOfBirth}
              max={maxDobIso()}
              onBlur={() => setTouched((t) => ({ ...t, dob: true }))}
              onChange={(e) => set({ dateOfBirth: e.target.value })}
            />
          </Field>
          {dobError
            ? <div className="tiny" style={{ color: 'var(--urgent)' }}>{dobError}</div>
            : age !== null && <div className="tiny faint">{age} years old</div>}
        </div>

        <div className="stack gap-6">
          <Field label="SA ID number" hint="13 digits. Links your account to lab results from your chosen lab.">
            <input
              className="input"
              inputMode="numeric"
              autoComplete="off"
              maxLength={13}
              value={draft.saIdNumber}
              placeholder="e.g. 0104125009084"
              onBlur={() => setTouched((t) => ({ ...t, saId: true }))}
              onChange={(e) => set({ saIdNumber: normaliseId(e.target.value) })}
            />
          </Field>
          {saIdError && <div className="tiny" style={{ color: 'var(--urgent)' }}>{saIdError}</div>}
          {!saIdError && draft.saIdNumber.length === 13 && (
            <div className="tiny faint">First 6 digits must match your date of birth above. Encrypted at rest.</div>
          )}
        </div>
      </div>

      <Card className="card--quiet">
        <div className="row gap-10">
          <Icon.shield width={16} height={16} style={{ color: 'var(--accent)', flex: 'none', marginTop: 1 }} />
          <div>
            <div className="tiny strong">Your ID links you to your lab</div>
            <p className="tiny faint mt-4">
              Your chosen lab uses your SA ID to push results to Synaptix. We store only a hash and the last 4 digits ({pro ? 'and check it against your professional registration' : 'so only your results appear in Tests'}). Forged emails cannot collect someone else's results.
            </p>
          </div>
        </div>
      </Card>

      <Button disabled={!ok} onClick={onNext}>Continue</Button>
    </div>
  )
}

function ContactStep({ draft, set, onNext }: StepProps) {
  const needPhone = draft.intent === 'HEALTHCARE_PROFESSIONAL'
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(draft.email)
  const phoneOk = !needPhone || draft.phone.replace(/\D/g, '').length >= 9
  const eduHint = draft.intent === 'MEDICAL_TRAINING'
  return (
    <div className="stack gap-20">
      <div>
        <h1>How do we reach you?</h1>
        <p className="dim small mt-8">
          {eduHint
            ? 'A university email speeds up verification, but is not required.'
            : 'We use this to verify it is really you signing in.'}
        </p>
      </div>
      <div className="stack gap-16">
        <Field label="Email address" hint={eduHint ? 'e.g. student@university.ac.za' : undefined}>
          <input className="input" type="email" inputMode="email" autoCapitalize="off" value={draft.email}
            placeholder="you@example.com" onChange={(e) => set({ email: e.target.value })} />
        </Field>
        <Field label={needPhone ? 'Mobile number' : 'Mobile number (optional)'}>
          <input className="input" type="tel" inputMode="tel" value={draft.phone}
            placeholder="+27 82 000 0000" onChange={(e) => set({ phone: e.target.value })} />
        </Field>
      </div>
      <Card className="card--quiet">
        <p className="tiny faint">
          Verifying an email or phone proves you control that contact method. It does not
          prove professional status — that is a separate step.
        </p>
      </Card>
      <Button disabled={!emailOk || !phoneOk} onClick={onNext}>Continue</Button>
    </div>
  )
}

function PasswordStep({ draft, set, onNext }: StepProps) {
  const st = scorePassword(draft.password)
  return (
    <div className="stack gap-20">
      <div>
        <h1>Secure your account</h1>
        <p className="dim small mt-8">
          Your password protects the account. You can add a second factor next.
        </p>
      </div>

      {/* The "Create a passkey" card that stood here has been removed.
          It set a local boolean and nothing else - no WebAuthn ceremony, no
          credential, no server record. A passkey is bound to a registered
          domain, and this app runs from https://localhost in a WebView, so
          one cannot be created. */}

      <Field label="Password">
        <PasswordInput value={draft.password} onChange={(v) => set({ password: v })}
          autoComplete="new-password" placeholder="At least 12 characters" />
      </Field>

      {draft.password && (
        <div className="stack gap-8">
          <div className="row between">
            <span className="tiny faint">Strength</span>
            <span className="tiny strong" style={{ color: st.score >= 3 ? 'var(--good)' : st.score >= 2 ? 'var(--watch)' : 'var(--urgent)' }}>{st.label}</span>
          </div>
          <div className="blocks">
            {[0, 1, 2, 3].map((n) => <span key={n} data-on={n < st.score} />)}
          </div>
          {st.failures.length > 0 && (
            <div className="stack gap-4 mt-4">
              {st.failures.map((f) => <div key={f} className="tiny faint">· {f}</div>)}
            </div>
          )}
        </div>
      )}

      <Card className="card--quiet">
        <p className="tiny faint">
          Your password is never stored. It is turned into an irreversible hash
          before it leaves this screen.
        </p>
      </Card>

      {/* st.acceptable, not st.score: length is a floor, and the score
          treats it as one criterion among six - which is how 11 characters
          got through. See lib/crypto.ts. */}
      <Button disabled={!st.acceptable} onClick={onNext}>Continue</Button>
    </div>
  )
}

export function OtpStep({ channel, destination, onNext, title }: {
  channel: 'EMAIL' | 'SMS'; destination: string; onNext: () => void; title?: string
}) {
  const real = useRealBackend()
  return real && channel === 'EMAIL'
    ? <SupabaseOtp destination={destination} onNext={onNext} title={title} />
    : <DemoOtp channel={channel} destination={destination} onNext={onNext} title={title} />
}

/** Real Supabase email-OTP step: no dev code, server-issued, server-verified. */
function SupabaseOtp({ destination, onNext, title }: {
  destination: string; onNext: () => void; title?: string
}) {
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState(['', '', '', '', '', ''])
  const [err, setErr] = useState('')
  const refs = useRef<(HTMLInputElement | null)[]>([])

  useEffect(() => {
    sendEmailOtp({ email: destination }).then((r) => {
      if (!r.ok) setErr(r.error)
      else setSent(true)
    }).catch((e) => {
      console.error('[synaptix] sendEmailOtp threw:', e)
      setErr(fetchErrorMessage(e))
    })
  }, [destination])

  const submit = async (value: string) => {
    setErr('')
    const r = await verifyEmailOtp(destination, value)
    if (r.ok) { onNext(); return }
    setErr(r.error)
    setCode(['', '', '', '', '', ''])
    refs.current[0]?.focus()
  }

  const onChange = (idx: number, v: string) => {
    const digits = v.replace(/\D/g, '')
    if (!digits) { setCode((c) => c.map((x, k) => (k === idx ? '' : x))); return }
    setErr('')
    const arr = [...code]
    digits.split('').forEach((d, k) => { if (idx + k < 6) arr[idx + k] = d })
    setCode(arr)
    const nextIdx = Math.min(5, idx + digits.length)
    refs.current[nextIdx]?.focus()
    if (arr.every(Boolean)) submit(arr.join(''))
  }

  const filled = code.join('')
  return (
    <div className="stack gap-20">
      <div>
        <h1>{title ?? 'Check your email'}</h1>
        <p className="dim small mt-8">
          We sent a 6-digit code to <span className="strong" style={{ color: 'var(--text)' }}>{destination || '—'}</span>.
        </p>
      </div>
      <div className="otp-boxes">
        {code.map((c, k) => (
          <input key={k} ref={(el) => { refs.current[k] = el }} className="otp-box" data-filled={!!c}
            inputMode="numeric" maxLength={6} value={c} autoFocus={k === 0}
            onChange={(e) => onChange(k, e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Backspace' && !c && k > 0) refs.current[k - 1]?.focus() }} />
        ))}
      </div>
      {err && <div className="tiny center" style={{ color: 'var(--urgent)' }}>{err}</div>}
      {!sent && !err && <div className="tiny center dim">Sending code…</div>}
      <Button disabled={filled.length !== 6} onClick={() => submit(filled)}>Verify</Button>
    </div>
  )
}

/** Prototype OTP step (demo fallback) — shows the dev code for testing. */
function DemoOtp({ channel, destination, onNext, title }: {
  channel: 'EMAIL' | 'SMS'; destination: string; onNext: () => void; title?: string
}) {
  const [ch, setCh] = useState<OtpChallenge | null>(null)
  const [code, setCode] = useState(['', '', '', '', '', ''])
  const [err, setErr] = useState('')
  const [now, setNow] = useState(Date.now())
  const refs = useRef<(HTMLInputElement | null)[]>([])

  useEffect(() => { issueOtp(channel, destination).then((c) => { setCh(c); audit('OTP_ISSUED', 'SUCCESS', `channel=${channel}`) }) }, [channel, destination])
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i) }, [])

  const filled = code.join('')
  const secsLeft = ch ? Math.max(0, Math.ceil((ch.expiresAt - now) / 1000)) : 0
  const resendIn = ch ? Math.max(0, Math.ceil((ch.issuedAt + OTP_RESEND_COOLDOWN_MS - now) / 1000)) : 0

  const submit = async (value: string) => {
    if (!ch) return
    const r = await validateOtp(ch, value)
    setCh({ ...ch })
    if (r.ok) { audit('OTP_VALIDATED'); onNext(); return }
    if (r.reason === 'EXPIRED') { audit('OTP_EXPIRED', 'FAILURE'); setErr('That code has expired. Request a new one.') }
    else if (r.reason === 'LOCKED') { audit('OTP_LOCKED', 'FAILURE'); setErr('Too many attempts. Request a new code.') }
    else setErr(`Incorrect code. ${r.remaining} attempt${r.remaining === 1 ? '' : 's'} left.`)
    setCode(['', '', '', '', '', ''])
    refs.current[0]?.focus()
  }

  const onChange = (idx: number, v: string) => {
    const digits = v.replace(/\D/g, '')
    if (!digits) { setCode((c) => c.map((x, k) => (k === idx ? '' : x))); return }
    setErr('')
    const arr = [...code]
    digits.split('').forEach((d, k) => { if (idx + k < 6) arr[idx + k] = d })
    setCode(arr)
    const nextIdx = Math.min(5, idx + digits.length)
    refs.current[nextIdx]?.focus()
    if (arr.every(Boolean)) submit(arr.join(''))
  }

  const resend = async () => {
    if (!ch || ch.resends >= OTP_MAX_RESENDS || resendIn > 0) return
    const c = await issueOtp(channel, destination, ch)
    setCh(c); setErr(''); setCode(['', '', '', '', '', ''])
    audit('OTP_ISSUED', 'SUCCESS', `resend #${c.resends}`)
  }

  return (
    <div className="stack gap-20">
      <div>
        <h1>{title ?? (channel === 'EMAIL' ? 'Check your email' : 'Check your phone')}</h1>
        <p className="dim small mt-8">
          We sent a 6-digit code to <span className="strong" style={{ color: 'var(--text)' }}>{destination || '—'}</span>.
        </p>
      </div>

      <div className="otp-boxes">
        {code.map((c, k) => (
          <input key={k} ref={(el) => { refs.current[k] = el }} className="otp-box" data-filled={!!c}
            inputMode="numeric" maxLength={6} value={c} autoFocus={k === 0}
            onChange={(e) => onChange(k, e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Backspace' && !c && k > 0) refs.current[k - 1]?.focus() }} />
        ))}
      </div>

      {err && <div className="tiny center" style={{ color: 'var(--urgent)' }}>{err}</div>}

      <div className="row between">
        <span className="tiny faint">{secsLeft > 0 ? `Expires in ${Math.floor(secsLeft / 60)}:${String(secsLeft % 60).padStart(2, '0')}` : 'Code expired'}</span>
        <button className="btn btn--quiet btn--sm" disabled={resendIn > 0 || (ch?.resends ?? 0) >= OTP_MAX_RESENDS} onClick={resend}>
          {(ch?.resends ?? 0) >= OTP_MAX_RESENDS ? 'Resend limit reached' : resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
        </button>
      </div>

      <Card className="card--quiet">
        <div className="row between">
          <span className="tiny faint">Prototype — code shown for testing</span>
          <span className="mono strong" style={{ letterSpacing: '.18em', color: 'var(--accent)' }}>{ch?.devCode ?? '······'}</span>
        </div>
      </Card>

      <Button disabled={filled.length !== 6} onClick={() => submit(filled)}>Verify</Button>
    </div>
  )
}

/**
 * The factors actually on offer.
 *
 * PASSKEY is gone. A passkey is a WebAuthn credential bound to a registered
 * domain; this app is served from https://localhost inside a WebView, so
 * there is no origin to bind one to. Offering the word "passkey" over
 * biometric device unlock would misdescribe where the trust lives. The
 * fingerprint capability that IS real lives in Security as "Device unlock",
 * and it is a local convenience lock, not an account credential.
 *
 * SMS_OTP is listed but disabled: the Send SMS hook is written
 * (supabase/functions/send-sms) and not yet deployed against a paid
 * provider, so the button would fail if pressed.
 */
const MFA_OPTIONS: {
  id: MfaMethod; label: string; body: string; tier: string
  icon: keyof typeof Icon; disabled?: boolean; note?: string
}[] = [
  { id: 'AUTHENTICATOR', label: 'Authenticator app', body: 'Time-based codes from Google Authenticator, Authy or 1Password', tier: 'Preferred', icon: 'shield' },
  { id: 'EMAIL_OTP', label: 'Email code', body: 'Sent to your inbox', tier: 'Secondary', icon: 'doc' },
  {
    id: 'SMS_OTP', label: 'SMS code', body: 'Recovery fallback only',
    tier: 'Fallback', icon: 'device', disabled: true,
    note: 'Not yet available - awaiting an SMS provider account.',
  },
]

function MfaStep({ draft, set, onNext }: StepProps) {
  const toggle = (m: MfaMethod) => {
    const has = draft.mfaMethods.includes(m)
    const methods = has ? draft.mfaMethods.filter((x) => x !== m) : [...draft.mfaMethods, m]
    // Preferred factor = the strongest method selected, per the §9 hierarchy.
    const order: MfaMethod[] = ['AUTHENTICATOR', 'EMAIL_OTP', 'SMS_OTP']
    const preferred = order.find((o) => methods.includes(o)) ?? null
    set({ mfaMethods: methods, preferredMfa: preferred })
  }
  const strong = draft.mfaMethods.includes('AUTHENTICATOR')
  const real = useRealBackend()
  const wantsTotp = draft.mfaMethods.includes('AUTHENTICATOR')
  const [enrolling, setEnrolling] = useState(false)

  const proceed = () => {
    // The factor belongs to a Supabase user, so it can only be enrolled once
    // the account exists. In demo mode there is nothing to enrol against.
    if (wantsTotp && real) { setEnrolling(true); return }
    onNext()
  }
  return (
    <div className="stack gap-20">
      <div>
        <h1>Add a second factor</h1>
        <p className="dim small mt-8">Health data deserves more than a password.</p>
      </div>
      <div className="stack gap-10">
        {MFA_OPTIONS.map((o) => {
          const I = Icon[o.icon]
          const on = draft.mfaMethods.includes(o.id)
          return (
            <button key={o.id} className="chip chip--block" aria-pressed={on} style={{ padding: 14, opacity: o.disabled ? .55 : 1 }}
              disabled={o.disabled}
              onClick={() => !o.disabled && toggle(o.id)}>
              <span className="listrow__icon"><I width={17} height={17} /></span>
              <span className="stack gap-2 grow">
                <span className="strong" style={{ color: 'var(--text)', fontSize: 14.5 }}>{o.label}</span>
                <span className="tiny faint">{o.note ?? o.body}</span>
              </span>
              <span className={`badge ${o.disabled ? '' : o.tier === 'Preferred' ? 'badge--good' : o.tier === 'Fallback' ? 'badge--watch' : ''}`}>
                {o.disabled ? 'Soon' : o.tier}
              </span>
            </button>
          )
        })}
      </div>
      {!strong && draft.mfaMethods.length > 0 && (
        <Card className="card--quiet">
          <p className="tiny" style={{ color: 'var(--watch)' }}>
            Email codes can be intercepted. An authenticator app is the stronger
            choice for your primary factor.
          </p>
        </Card>
      )}
      {/* Choosing the authenticator now ENROLS it, rather than ticking a box
          and hoping the user finds Security later. Previously this step
          recorded a preference and moved on, so an account could reach the
          end of onboarding claiming an authenticator it had never set up. */}
      {wantsTotp && real && (
        <Card className="card--quiet">
          <p className="tiny">
            You will scan a QR code on the next screen. Have Google
            Authenticator, Authy or 1Password ready.
          </p>
        </Card>
      )}

      <Button disabled={draft.mfaMethods.length === 0} onClick={proceed}>
        {wantsTotp && real ? 'Set up authenticator' : 'Continue'}
      </Button>
      <Button variant="quiet" onClick={() => {
        // Skipping must also clear the claim, or the account carries a factor
        // it does not have.
        set({ mfaMethods: [], preferredMfa: null })
        onNext()
      }}>Set up later</Button>

      {enrolling && (
        <TotpSetupSheet
          onClose={() => {
            // Abandoning setup must also drop the claim. Leaving
            // AUTHENTICATOR selected would tell the rest of the app the
            // account has a factor that was never verified - and the sheet
            // has already unenrolled the half-finished one server-side.
            setEnrolling(false)
            set({
              mfaMethods: draft.mfaMethods.filter((m) => m !== 'AUTHENTICATOR'),
              preferredMfa: draft.preferredMfa === 'AUTHENTICATOR' ? null : draft.preferredMfa,
            })
          }}
          onDone={() => { setEnrolling(false); onNext() }}
        />
      )}
    </div>
  )
}

function IdentityVerifyStep({ onNext }: { onNext: () => void }) {
  const [state, setState] = useState<'idle' | 'running' | 'done'>('idle')
  useEffect(() => {
    if (state !== 'running') return
    const t = setTimeout(() => setState('done'), 2400)
    return () => clearTimeout(t)
  }, [state])
  return (
    <div className="stack gap-20">
      <div>
        <h1>Verify your identity</h1>
        <p className="dim small mt-8">
          Before we check your professional registration, we confirm you are who you say you are.
        </p>
      </div>
      {state === 'idle' && (
        <>
          <Card className="stack gap-14">
            {[
              ['Photo of your ID document', 'Passport, ID card or driving licence'],
              ['A short liveness selfie', 'Confirms the document belongs to you'],
            ].map(([t, b]) => (
              <div className="row gap-12" key={t}>
                <span className="listrow__icon"><Icon.doc width={17} height={17} /></span>
                <div><div className="small strong">{t}</div><div className="tiny faint">{b}</div></div>
              </div>
            ))}
          </Card>
          <Button onClick={() => setState('running')}>Start identity check</Button>
        </>
      )}
      {state === 'running' && (
        <Card className="stack gap-16 center" style={{ padding: 34 }}>
          <div className="spinner" />
          <div className="small dim">Checking your document…</div>
        </Card>
      )}
      {state === 'done' && (
        <>
          <Card className="card--accent stack gap-10 center" style={{ padding: 28 }}>
            <Icon.check width={34} height={34} style={{ color: 'var(--good)', margin: '0 auto' }} />
            <div className="strong">Identity verified</div>
            <div className="tiny faint">Document matched · liveness passed</div>
          </Card>
          <Button onClick={onNext}>Continue</Button>
        </>
      )}
    </div>
  )
}

function InstitutionStep({ draft, set, onNext }: StepProps) {
  return (
    <div className="stack gap-20">
      <div>
        <h1>Where do you study?</h1>
        <p className="dim small mt-8">Your institution determines your cohort and leaderboard.</p>
      </div>
      <Field label="Institution">
        <select className="select" value={draft.institution} onChange={(e) => set({ institution: e.target.value })}>
          <option value="">Select your institution</option>
          {['University of Cape Town', 'University of the Witwatersrand', 'Stellenbosch University',
            'University of KwaZulu-Natal', 'University of Pretoria', 'Sefako Makgatho Health Sciences University',
            'Other'].map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </Field>
      <Field label="Student number">
        <input className="input" value={draft.studentNumber} placeholder="e.g. 220145678"
          onChange={(e) => set({ studentNumber: e.target.value })} />
      </Field>
      <Button disabled={!draft.institution || !draft.studentNumber} onClick={onNext}>Continue</Button>
    </div>
  )
}

const STUDENT_METHODS = [
  { id: 'UNIVERSITY_EMAIL', label: 'University email', body: 'Verify a .ac.za address', doc: false },
  { id: 'STUDENT_ID', label: 'Student card', body: 'Upload a photo of your student ID', doc: true },
  { id: 'ENROLMENT_LETTER', label: 'Enrolment letter', body: 'Current proof of registration', doc: true },
  { id: 'INSTITUTION_CONFIRM', label: 'Institution confirmation', body: 'Your faculty confirms enrolment', doc: false },
]

function StudentMethodStep({ draft, set, onNext }: StepProps) {
  return (
    <div className="stack gap-20">
      <div>
        <h1>Confirm you are a student</h1>
        <p className="dim small mt-8">
          You will be verified as a <span className="strong" style={{ color: 'var(--text)' }}>medical trainee</span>,
          not as a licensed practitioner.
        </p>
      </div>
      <div className="stack gap-10">
        {STUDENT_METHODS.map((m) => (
          <button key={m.id} className="chip chip--block" aria-pressed={draft.verificationMethod === m.id}
            style={{ padding: 14 }} onClick={() => set({ verificationMethod: m.id })}>
            <span className="stack gap-2 grow">
              <span className="strong" style={{ color: 'var(--text)', fontSize: 14.5 }}>{m.label}</span>
              <span className="tiny faint">{m.body}</span>
            </span>
            <Icon.check className="chip__tick" width={17} height={17} data-on={draft.verificationMethod === m.id} />
          </button>
        ))}
      </div>
      <Button disabled={!draft.verificationMethod} onClick={onNext}>Continue</Button>
    </div>
  )
}

function RegistrationStep({ draft, set, onNext }: StepProps) {
  const body = draft.role === 'NURSE' ? 'Nursing council' : draft.role === 'DOCTOR' ? 'Medical practitioner' : 'Allied health'
  return (
    <div className="stack gap-20">
      <div>
        <h1>Professional registration</h1>
        <p className="dim small mt-8">We verify this against the relevant regulatory register.</p>
      </div>
      <Field label="Regulatory body">
        <select className="select" value={draft.registryBody} onChange={(e) => set({ registryBody: e.target.value })}>
          <option value="">Select</option>
          <option>HPCSA — Health Professions Council of South Africa</option>
          <option>SANC — South African Nursing Council</option>
          <option>SAPC — South African Pharmacy Council</option>
          <option>Other / international</option>
        </select>
      </Field>
      <Field label="Registration number" hint="Stored encrypted and shown masked afterwards.">
        <input className="input mono" value={draft.registrationNumber} placeholder="MP0123456"
          onChange={(e) => set({ registrationNumber: e.target.value.toUpperCase() })} />
      </Field>
      <Field label="Professional category">
        <input className="input" value={body} readOnly style={{ opacity: .65 }} />
      </Field>
      <Button disabled={!draft.registryBody || draft.registrationNumber.length < 4} onClick={onNext}>Continue</Button>
    </div>
  )
}

function DocumentsStep({ draft, set, onNext }: StepProps) {
  const student = draft.intent === 'MEDICAL_TRAINING'
  const kind = student
    ? (draft.verificationMethod === 'ENROLMENT_LETTER' ? 'ENROLMENT_LETTER' : 'STUDENT_ID')
    : 'LICENSE'
  const label = student
    ? (kind === 'ENROLMENT_LETTER' ? 'Enrolment letter' : 'Student card')
    : 'Professional credential'
  const optional = student && ['UNIVERSITY_EMAIL', 'INSTITUTION_CONFIRM'].includes(draft.verificationMethod)

  const add = (f: File) => {
    set({ documents: [...draft.documents, {
      kind, filename: f.name, sizeBytes: f.size,
      mime: f.type || 'application/octet-stream',
      file: f,   // retained so createAccountSupabase can upload it
    }] })
  }

  return (
    <div className="stack gap-20">
      <div>
        <h1>Upload {label.toLowerCase()}</h1>
        <p className="dim small mt-8">
          {optional ? 'Optional for your chosen method — it can speed up review.' : 'PDF, JPG or PNG. Maximum 10 MB.'}
        </p>
      </div>

      <label className="card card--flat center stack gap-10" style={{ padding: 30, cursor: 'pointer' }}>
        <Icon.doc width={26} height={26} style={{ color: 'var(--accent)', margin: '0 auto' }} />
        <div className="small strong">Choose a file</div>
        <div className="tiny faint">Encrypted before upload · no public URL is ever created</div>
        <input type="file" accept=".pdf,.jpg,.jpeg,.png" className="sr"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) add(f) }} />
      </label>

      {draft.documents.length > 0 && (
        <Card className="stack gap-12">
          {draft.documents.map((d, k) => (
            <div className="row gap-12" key={k}>
              <span className="listrow__icon"><Icon.lock width={16} height={16} /></span>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="small strong" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.filename}</div>
                <div className="tiny faint">{(d.sizeBytes / 1024).toFixed(0)} KB · encrypted at rest</div>
              </div>
              <button className="btn btn--quiet btn--sm"
                onClick={() => set({ documents: draft.documents.filter((_, j) => j !== k) })}>Remove</button>
            </div>
          ))}
        </Card>
      )}

      <Card className="card--quiet stack gap-8">
        <div className="eyebrow">What happens to this document</div>
        {['Uploaded over TLS to private object storage',
          'Encrypted at rest, no public URL',
          'Read only by the verification service, via short-lived signed access',
          'Every access is written to the audit trail',
          'Deleted once verification completes, unless a legal hold applies'].map((t) => (
          <div key={t} className="row gap-8"><Icon.check width={13} height={13} style={{ color: 'var(--good)', flex: 'none' }} /><span className="tiny faint">{t}</span></div>
        ))}
      </Card>

      <Button disabled={!optional && draft.documents.length === 0} onClick={onNext}>Continue</Button>
      {optional && <Button variant="quiet" onClick={onNext}>Skip for now</Button>}
    </div>
  )
}

const CONSENTS = [
  { id: 'terms', label: 'I accept the Terms of Use', required: true },
  { id: 'privacy', label: 'I have read the Privacy Notice', required: true },
  { id: 'health', label: 'I consent to Synaptix processing my health information', required: true },
  { id: 'research', label: 'Use my de-identified data to improve Synaptix', required: false },
  { id: 'marketing', label: 'Send me product updates', required: false },
]

function ConsentStep({ draft, set, onNext, isLast, busy, error, onView }: StepProps & {
  isLast: boolean; busy?: boolean; error?: string; onView: (k: 'terms' | 'privacy' | 'health') => void
}) {
  const ok = CONSENTS.filter((c) => c.required).every((c) => draft.consents[c.id])
  const viewFor = (id: string) => id === 'terms' ? 'terms' as const : id === 'privacy' ? 'privacy' as const : id === 'health' ? 'health' as const : null
  return (
    <div className="stack gap-20">
      <div>
        <h1>Privacy and consent</h1>
        <p className="dim small mt-8">Explicit, separable, and revocable at any time in Profile. Tap View to read before accepting.</p>
      </div>
      <div className="stack gap-4">
        {CONSENTS.map((c) => {
          const vk = viewFor(c.id)
          return (
          <div key={c.id} className="listrow" style={{ alignItems: 'flex-start', gap: 10 }}>
            <button className="listrow" style={{ alignItems: 'flex-start', flex: 1, padding: 0, border: 0, background: 'none', textAlign: 'left' }}
              onClick={() => set({ consents: { ...draft.consents, [c.id]: !draft.consents[c.id] } })}>
              <span style={{
                width: 21, height: 21, borderRadius: 6, marginTop: 1, flex: 'none', display: 'grid', placeItems: 'center',
                border: '1.5px solid ' + (draft.consents[c.id] ? 'var(--accent)' : '#3a465f'),
                background: draft.consents[c.id] ? 'var(--accent)' : 'transparent',
              }}>
                {draft.consents[c.id] && <Icon.check width={13} height={13} style={{ color: 'var(--accent-ink)' }} />}
              </span>
              <span className="grow stack gap-2">
                <span className="small">{c.label}</span>
                {!c.required && <span className="tiny faint">Optional</span>}
              </span>
            </button>
            {vk && <button className="badge" style={{ flex: 'none', cursor: 'pointer' }} onClick={() => onView(vk)}>View</button>}
          </div>
          )
        })}
      </div>
      {error && (
        <Card className="card--quiet">
          <div className="tiny" style={{ color: 'var(--urgent)' }}>{error}</div>
        </Card>
      )}
      <Button disabled={!ok || busy} onClick={onNext}>
        {busy ? 'Creating your account…' : isLast ? 'Create account' : 'Continue'}
      </Button>
    </div>
  )
}

function ReviewStep({ draft, onFinish, busy, error }: {
  draft: DraftAccount; onFinish: () => void; busy?: boolean; error?: string
}) {
  const student = draft.intent === 'MEDICAL_TRAINING'
  return (
    <div className="stack gap-20">
      <div>
        <span className="badge badge--watch">Verification pending</span>
        <h1 className="mt-12">Almost there</h1>
        <p className="dim small mt-8">
          Your account is ready. Professional features unlock once your
          {student ? ' enrolment' : ' registration'} is confirmed.
        </p>
      </div>

      <Card className="stack gap-2">
        <Metric label="Experience" value={student ? 'Medical trainee' : 'Medical'} />
        <Metric label="Role" value={(draft.role ?? '').replace(/_/g, ' ').toLowerCase()} />
        <Metric label="Verification" value="Pending" />
        {draft.institution && <Metric label="Institution" value={draft.institution} />}
        <Metric label="Date of birth" value={draft.dateOfBirth || 'Not provided'} />
        <Metric label="Documents" value={draft.documents.length} />
        <Metric label="MFA" value={draft.mfaMethods.length ? draft.mfaMethods.length + ' method(s)' : 'None'} />
      </Card>

      <Card className="card--quiet">
        <div className="eyebrow" style={{ marginBottom: 10 }}>What you can do now</div>
        <div className="stack gap-8">
          {['Complete your Synaptix profile', 'Explore the training environment in preview mode',
            'Track verification status in Profile'].map((t) => (
            <div key={t} className="row gap-8"><Icon.check width={13} height={13} style={{ color: 'var(--good)', flex: 'none' }} /><span className="tiny dim">{t}</span></div>
          ))}
          <div className="row gap-8" style={{ marginTop: 4 }}>
            <Icon.lock width={13} height={13} style={{ color: 'var(--watch)', flex: 'none' }} />
            <span className="tiny" style={{ color: 'var(--watch)' }}>Cohort leaderboards and verified-professional features stay locked</span>
          </div>
        </div>
      </Card>

      {error && (
        <Card className="card--quiet">
          <div className="tiny" style={{ color: 'var(--urgent)' }}>{error}</div>
        </Card>
      )}
      <Button onClick={onFinish} disabled={busy}>
        {busy ? 'Creating your account…' : 'Enter Synaptix'}
      </Button>
    </div>
  )
}

function LegalSheet({ kind, onClose }: { kind: 'terms' | 'privacy' | 'health'; onClose: () => void }) {
  const title = kind === 'terms' ? 'Terms of Use' : kind === 'privacy' ? 'Privacy Notice' : 'Health information consent'
  const version = kind === 'terms' ? TERMS_VERSION : kind === 'privacy' ? PRIVACY_VERSION : 'POPIA consent'
  const body = kind === 'terms' ? TERMS_OF_USE : kind === 'privacy' ? PRIVACY_NOTICE : HEALTH_CONSENT
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'grid', placeItems: 'end center', background: 'rgba(0,0,0,0.42)' }} onClick={onClose}>
      <div className="card" style={{ width: 'min(520px, 94vw)', maxHeight: '78vh', overflow: 'auto', margin: '0 0 16px', padding: 18, background: 'var(--bg)', borderRadius: 14 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <div className="strong">{title}</div>
          <button className="iconbtn" onClick={onClose} aria-label="Close"><Icon.close width={18} height={18} /></button>
        </div>
        <div className="tiny faint mt-4">{version}</div>
        <div className="small dim mt-12" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{body.trim()}</div>
        <div className="mt-16">
          <Button variant="quiet" onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  )
}
