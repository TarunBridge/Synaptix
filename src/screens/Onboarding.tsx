import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Field, PasswordInput, Icon, Steps, Metric, Sheet } from '../components/ui'
import { PhoneShell } from '../components/shell'
import { Wordmark } from './Splash'
import { scorePassword, issueOtp, validateOtp, OTP_MAX_RESENDS, OTP_RESEND_COOLDOWN_MS, type OtpChallenge } from '../lib/crypto'
import { useRealBackend } from '../lib/auth/provider'
import { sendEmailOtp, verifyEmailOtp, fetchErrorMessage, sendPhoneOtp, verifyPhoneOtp, signupState } from '../lib/auth/supabaseAuth'
import { createAccount, emptyDraft, roleFromIntent, experienceForRole, type DraftAccount } from '../lib/app'
import { screenText } from '../lib/moderation'
import { TotpSetupSheet } from './TotpSetup'
import {
  ageFrom, initials, maxDobIso, minDobIso, processAvatar, sanitiseName,
  validateDob, validateName,
} from '../lib/image'
import { normaliseId, validateSaId } from '../lib/saId'
import { pushBackHandler } from '../lib/platform'
import { BUILD_LINE } from '../lib/version'
import {
  TERMS_SECTIONS, PRIVACY_SECTIONS, HEALTH_SECTIONS,
  TERMS_TITLE, PRIVACY_TITLE, HEALTH_TITLE,
  TERMS_VERSION, PRIVACY_VERSION,
  type LegalBlock,
} from '../lib/legal'
import type { MfaMethod, Role } from '../lib/types'
import { audit } from '../lib/store'

type StepId =
  | 'welcome' | 'intent' | 'roleDetail' | 'identity' | 'contact' | 'password'
  | 'emailOtp' | 'phoneOtp' | 'mfa' | 'identityVerify' | 'institution'
  | 'studentMethod' | 'registration' | 'documents' | 'consent' | 'review'

function stepsFor(d: DraftAccount): StepId[] {
  if (!d.intent) return ['welcome', 'intent']

  /*
   * A number that was given must be verified, for everyone.
   *
   * This used to be hard-wired per intent: only the healthcare-professional path
   * carried a phoneOtp step, so a trainee who typed a number had it stored
   * unverified, and only the email code was ever asked for. A contact method you
   * cannot prove is worth nothing - it is the number a code would be sent to if
   * the email were compromised - so the step now follows the field rather than
   * the intent.
   */
  const contactProof: StepId[] = d.phone.replace(/\D/g, '').length >= 9
    ? ['emailOtp', 'phoneOtp']
    : ['emailOtp']

  if (d.intent === 'PERSONAL_HEALTH')
    return ['welcome', 'intent', 'identity', 'contact', 'password', ...contactProof, 'mfa', 'consent']
  if (d.intent === 'MEDICAL_TRAINING')
    return ['welcome', 'intent', 'identity', 'contact', 'password', ...contactProof, 'mfa',
      'institution', 'studentMethod', 'documents', 'consent', 'review']
  return ['welcome', 'intent', 'roleDetail', 'identity', 'contact', 'password', ...contactProof,
    'mfa', 'identityVerify', 'registration', 'documents', 'consent', 'review']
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

  /*
   * The phone's back key, doing what the arrow does.
   *
   * The wizard's steps are component state, so the WebView had no history entry
   * for them: one press on the hardware key abandoned the whole signup and
   * returned to the welcome screen, which is what was reported. This hands the
   * key to the step machine first, closes a legal sheet if one is open, and
   * declines at the first step so the app-level handler can minimise instead of
   * throwing away a filled-in form.
   */
  useEffect(() => pushBackHandler(() => {
    if (legal) { setLegal(null); return true }
    if (i > 0) { setI((n) => n - 1); return true }
    return false
  }), [i, legal])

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
          {step === 'emailOtp' && (
            <OtpStep channel="EMAIL" destination={draft.email}
              onSignIn={() => nav('/login')}
              onBackToEmail={() => setI(0)}
              onNext={() => { set({ emailVerified: true }); next() }} />
          )}
          {step === 'phoneOtp' && (
            <OtpStep channel="SMS" destination={draft.phone} title="Check your phone"
              onSignIn={() => nav('/login')} onBackToEmail={() => setI(0)}
              onNext={() => { set({ phoneVerified: true }); next() }} />
          )}
          {step === 'mfa' && <MfaStep draft={draft} set={set} onNext={next} />}
          {step === 'identityVerify' && <IdentityVerifyStep draft={draft} set={set} onNext={next} />}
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
        {/* Which bundle is running, visible before any account exists. */}
        <p className="tiny faint center" style={{ marginTop: 6 }}>Synaptix {BUILD_LINE}</p>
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
              min={minDobIso()}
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
  /*
   * Only a patient may leave the mobile number blank.
   *
   * A trainee or a professional is verified against an institution and a
   * register, and a reachable number is part of that record; a patient reading
   * her own results does not need one. When a number is given, it is verified by
   * text whichever path you are on - see stepsFor.
   */
  const patient = draft.intent === 'PERSONAL_HEALTH'
  const needPhone = !patient
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(draft.email)
  const phoneDigits = draft.phone.replace(/\D/g, '')
  const phoneOk = !needPhone || phoneDigits.length >= 9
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
        <Field
          label={needPhone ? 'Mobile number' : 'Mobile number (optional)'}
          hint={needPhone ? 'We text a code to this number.' : undefined}
        >
          <input className="input" type="tel" inputMode="numeric" autoComplete="tel"
            value={draft.phone} placeholder="082 123 4567"
            /* Letters are stripped as typed rather than rejected, so the field
               simply refuses them. A leading + is kept, because an international
               number is legitimate; everything else must be a digit. */
            onChange={(e) => {
              const raw = e.target.value
              const plus = raw.trim().startsWith('+')
              const digits = raw.replace(/\D/g, '').slice(0, 15)
              set({ phone: (plus ? '+' : '') + digits })
            }} />
        </Field>
      </div>
      <Card className="card--quiet">
        <p className="tiny faint">
          {phoneDigits.length >= 9
            ? 'We will send a code to both the email address and the number, so each one is proven.'
            : patient
            ? 'You can add a number later in Profile. Without one, we only prove your email.'
            : 'A number is required for a professional account, and we send a code to it.'}
          {' '}Neither proves professional status - that is a separate step.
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

export function OtpStep({ channel, destination, onNext, title, onSignIn, onBackToEmail }: {
  channel: 'EMAIL' | 'SMS'; destination: string; onNext: () => void; title?: string
  onSignIn: () => void; onBackToEmail: () => void
}) {
  const real = useRealBackend()
  if (!real) return <DemoOtp channel={channel} destination={destination} onNext={onNext} title={title} />
  // Both channels are real now: the project sends the email code itself, and the
  // SMS code comes from whichever provider the Send SMS hook points at. If no
  // provider is configured, sendPhoneOtp reports that instead of pretending.
  return (
    <SupabaseOtp channel={channel} destination={destination} onNext={onNext} title={title}
      onSignIn={onSignIn} onBackToEmail={onBackToEmail} />
  )
}

/**
 * The six code boxes, shared by the real and the demo OTP step.
 *
 * Pasting a code used to leave the whole string sitting in the first box: the
 * input carried maxLength={6} and the distribute branch ran off React state that
 * had not committed yet, so the digits were written into a copy of the previous
 * array and the paste appeared to do nothing but fill one box.
 *
 * The paste is now handled explicitly - preventDefault, read the clipboard,
 * spread the digits across the boxes and focus the next empty one - and each
 * box holds exactly one character. Autofill from the notification also works,
 * because the first box accepts a one-time-code.
 */
function OtpBoxes({ code, setCode, onComplete }: {
  code: string[]; setCode: (next: string[]) => void; onComplete: (value: string) => void
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([])

  const apply = (idx: number, raw: string) => {
    /* A box that already holds a digit returns "old+new" when typed into, so drop
       the character the box was already showing before distributing. */
    let digits = raw.replace(/\D/g, '')
    if (digits.length === 2 && digits[0] === code[idx]) digits = digits.slice(1)
    if (!digits) {
      const cleared = code.map((x, k) => (k === idx ? '' : x))
      setCode(cleared)
      return
    }
    const next = code.map((x) => x)
    for (let k = 0; k < digits.length && idx + k < 6; k++) next[idx + k] = digits[k]
    setCode(next)
    const focus = Math.min(5, idx + digits.length)
    refs.current[focus]?.focus()
    if (next.every(Boolean)) onComplete(next.join(''))
  }

  return (
    <div className="otp-boxes">
      {code.map((c, k) => (
        <input
          key={k}
          ref={(el) => { refs.current[k] = el }}
          className="otp-box"
          data-filled={!!c}
          inputMode="numeric"
          autoComplete={k === 0 ? 'one-time-code' : 'off'}
          /* 6, not 1.
             With maxLength={1} an Android keyboard's own Paste button inserts the
             whole code as one input event, the browser truncates it to a single
             character, and every digit lands in the first box - the same symptom
             as the original bug, from a different cause. Allowing the value
             through and distributing it in onChange handles typing, the paste
             event, IME insertion and autofill identically. */
          maxLength={6}
          value={c}
          autoFocus={k === 0}
          onChange={(e) => apply(k, e.target.value)}
          onPaste={(e) => {
            e.preventDefault()
            const text = e.clipboardData.getData('text')
            if (text) apply(k, text)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !c && k > 0) refs.current[k - 1]?.focus()
          }}
        />
      ))}
    </div>
  )
}

/**
 * The real code step: Supabase issues it, Supabase verifies it.
 *
 * A resend appears after 30 seconds.
 *
 * There was no resend at all before this, on either channel. If a text never
 * arrived - no credit on the gateway, a wrong digit, a weak signal - the only way
 * forward was to back out of signup and start again, which also burned a fresh
 * account. The button waits 30 seconds so it cannot be used to hammer the
 * provider, then allows three attempts, which matches what the project's auth
 * rate limits will tolerate.
 */
const RESEND_WAIT_S = 30
const RESEND_MAX = 3

function SupabaseOtp({ channel = 'EMAIL', destination, onNext, title, onSignIn, onBackToEmail }: {
  channel?: 'EMAIL' | 'SMS'
  destination: string; onNext: () => void; title?: string
  onSignIn: () => void; onBackToEmail: () => void
}) {
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState(['', '', '', '', '', ''])
  const [err, setErr] = useState('')
  const [notice, setNotice] = useState('')
  const [alreadyRegistered, setAlreadyRegistered] = useState(false)
  const [sending, setSending] = useState(false)
  const [resends, setResends] = useState(0)
  const [wait, setWait] = useState(0)

  const send = useCallback(async (isResend: boolean) => {
    setSending(true)
    if (isResend) setCode(['', '', '', '', '', ''])
    setErr(''); setNotice('')
    try {
      /*
       * Before creating an account, find out whether one already exists.
       *
       * The emailed code is also a sign-in, so an existing address would otherwise
       * be logged straight into the old account without a password - a signup that
       * silently became a login. Checking first turns that into a clear screen with
       * a route to the sign-in page.
       */
      if (channel === 'EMAIL' && !isResend) {
        /*
         * Ask the signup-state function first.
         *
         * It only answers 'exists' for an account whose onboarding actually finished;
         * a provisional row left behind by an abandoned attempt is deleted so this
         * attempt starts clean. The previous check asked Supabase directly, which both
         * sent a code as a side effect and refused the address because the provisional
         * row existed.
         */
        const state = await signupState(destination)
        if (state === 'exists') { setAlreadyRegistered(true); setSending(false); return }
      }
      const r = channel === 'SMS'
        ? await sendPhoneOtp(destination)
        : await sendEmailOtp({ email: destination })
      if (!r.ok) { setErr(r.error); return }
      setSent(true)
      setWait(RESEND_WAIT_S)
      if (isResend) setNotice(`A new code is on its way to ${destination}.`)
    } catch (e) {
      console.error('[synaptix] sending the code threw:', e)
      setErr(fetchErrorMessage(e))
    } finally {
      setSending(false)
    }
  }, [channel, destination])

  useEffect(() => { void send(false) }, [send])

  // One-second tick, only while a countdown is running.
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  const submit = async (value: string) => {
    setErr(''); setNotice('')
    const r = channel === 'SMS'
      ? await verifyPhoneOtp(destination, value)
      : await verifyEmailOtp(destination, value)
    if (r.ok) { onNext(); return }
    setErr(r.error)
    setCode(['', '', '', '', '', ''])
  }

  const resend = () => {
    if (sending || wait > 0 || resends >= RESEND_MAX) return
    setResends((n) => n + 1)
    void send(true)
  }

  if (alreadyRegistered) {
    return (
      <div className="stack gap-20">
        <div>
          <h1>You already have an account</h1>
          <p className="dim small mt-8">
            <span className="strong" style={{ color: 'var(--text)' }}>{destination}</span> is
            already registered with Synaptix. Sign in instead of creating a second account.
          </p>
        </div>
        <Card className="card--quiet">
          <p className="tiny faint">
            If you have forgotten the password, use Trouble signing in on the sign-in
            screen and we will email you a six-digit code to set a new one.
          </p>
        </Card>
        <Button onClick={() => onSignIn()}>Go to sign in</Button>
        <Button variant="quiet" onClick={() => { setAlreadyRegistered(false); onBackToEmail() }}>
          Use a different email
        </Button>
      </div>
    )
  }

  const filled = code.join('')
  const exhausted = resends >= RESEND_MAX
  const label = exhausted
    ? 'Resend limit reached'
    : wait > 0
    ? `Resend code in ${wait}s`
    : 'Resend code'

  return (
    <div className="stack gap-20">
      <div>
        <h1>{title ?? (channel === 'SMS' ? 'Check your phone' : 'Check your email')}</h1>
        <p className="dim small mt-8">
          We sent a 6-digit code to <span className="strong" style={{ color: 'var(--text)' }}>{destination || '—'}</span>.
        </p>
      </div>

      <OtpBoxes code={code} setCode={setCode} onComplete={submit} />

      {err && <div className="tiny center" style={{ color: 'var(--urgent)' }}>{err}</div>}
      {notice && <div className="tiny center" style={{ color: 'var(--good)' }}>{notice}</div>}
      {!sent && !err && <div className="tiny center dim">Sending code…</div>}

      <Button disabled={filled.length !== 6} onClick={() => submit(filled)}>Verify</Button>

      <div className="row between" style={{ paddingTop: 2 }}>
        <span className="tiny faint">
          {channel === 'SMS' ? 'Wrong number? Go back and correct it.' : 'Check your spam folder too.'}
        </span>
        <button
          className="btn btn--quiet btn--sm"
          disabled={sending || wait > 0 || exhausted}
          onClick={resend}
        >
          {sending ? 'Sending…' : label}
        </button>
      </div>

      {exhausted && (
        <div className="tiny center faint">
          You have requested the maximum number of codes. Wait a few minutes, or go
          back and check the {channel === 'SMS' ? 'number' : 'address'} you entered.
        </div>
      )}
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

      <OtpBoxes code={code} setCode={setCode} onComplete={submit} />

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
  /*
   * SMS is deliberately NOT a second factor here.
   *
   * A factor is something only you hold - a code generator on your own device. A
   * text arrives on a SIM, and a SIM can be swapped, so offering "SMS code" beside
   * an authenticator would overstate what it protects. The number is still proven,
   * by text, on the contact step of signup; that is what the phoneOtp step is for.
   * The card under this list says so, rather than leaving a toggle that enrols
   * nothing.
   */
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
      <Card className="card--quiet">
        <div className="row gap-10">
          <Icon.device width={15} height={15} style={{ color: 'var(--text-faint)', flex: 'none', marginTop: 2 }} />
          <p className="tiny faint">
            Your mobile number was proved by text during signup. That makes it a
            verified contact method, not a second factor - a text can be taken over
            with a SIM swap, which is why the options above are the ones you hold.
          </p>
        </div>
      </Card>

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

/**
 * Identity evidence.
 *
 * This step used to be theatre: one button, a 2.4-second spinner, then "Identity
 * verified - document matched, liveness passed", with no document ever uploaded and
 * no human ever looking. An applicant could reach the rest of the flow having proved
 * nothing, which is the opposite of what the screen claimed.
 *
 * It now collects the two things the review desk needs - a photo of an identity
 * document, and a selfie - and submits them. It does not verify anybody: the
 * documents go into the same private bucket as the professional evidence, and
 * identity_verified stays false until a reviewer sets it. The applicant is told
 * plainly that they are waiting on a person.
 */
function IdentityVerifyStep({ draft, set, onNext }: StepProps) {
  const [idDoc, setIdDoc] = useState<{ filename: string; sizeBytes: number; mime: string; file?: File } | null>(null)
  const [selfie, setSelfie] = useState<{ filename: string; sizeBytes: number; mime: string; file?: File } | null>(null)
  const [err, setErr] = useState('')

  const pick = (
    file: File | undefined,
    setter: (v: { filename: string; sizeBytes: number; mime: string; file?: File } | null) => void,
  ) => {
    if (!file) return
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
      setErr('Use a photo or a PDF.'); return
    }
    if (file.size > 10 * 1024 * 1024) { setErr('That file is larger than 10 MB.'); return }
    setErr('')
    setter({ filename: file.name, sizeBytes: file.size, mime: file.type || 'image/jpeg', file })
  }

  const submit = () => {
    if (!idDoc || !selfie) return
    // Both go into the same private bucket as the other evidence. The filenames
    // distinguish them, because the desk needs to know which is which.
    const add = (d: typeof idDoc, label: string) => d && ({
      kind: 'ID_DOCUMENT',
      filename: `${label}-${d.filename}`,
      sizeBytes: d.sizeBytes, mime: d.mime, file: d.file,
    })
    const extra = [add(idDoc, 'id-document'), add(selfie, 'liveness-selfie')].filter(Boolean)
    set({ documents: [...draft.documents, ...(extra as typeof draft.documents)] })
    onNext()
  }

  const Slot = ({ title, body, value, setter }: {
    title: string; body: string
    value: { filename: string } | null
    setter: (v: { filename: string; sizeBytes: number; mime: string; file?: File } | null) => void
  }) => (
    <label className="card card--flat stack gap-8 center" style={{ padding: 22, cursor: 'pointer' }}>
      <Icon.doc width={22} height={22} style={{ color: value ? 'var(--good)' : 'var(--accent)', margin: '0 auto' }} />
      <div className="small strong">{value ? value.filename : title}</div>
      <div className="tiny faint">{value ? 'Chosen - tap to replace' : body}</div>
      <input type="file" accept="image/*,application/pdf" className="sr"
        onChange={(e) => pick(e.target.files?.[0], setter)} />
    </label>
  )

  return (
    <div className="stack gap-20">
      <div>
        <h1>Verify your identity</h1>
        <p className="dim small mt-8">
          Before we check your professional registration, we need to confirm you are
          who you say you are. Two documents, then a reviewer looks at them.
        </p>
      </div>

      <Slot title="Photo of your ID document" body="Passport, ID card or driving licence"
        value={idDoc} setter={setIdDoc} />
      <Slot title="A short liveness selfie" body="A photo of your face, so the desk can match it to the document"
        value={selfie} setter={setSelfie} />

      {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}

      <Card className="card--quiet">
        <p className="tiny faint">
          Both files go to a private store that only a reviewer can open, and every
          time one is opened it is recorded. They are deleted once the decision is made.
        </p>
      </Card>

      <Button disabled={!idDoc || !selfie} onClick={submit}>
        Submit for review
      </Button>
      <p className="tiny center faint">
        Your identity is not verified yet. A reviewer decides, and you can watch the
        status in Profile.
      </p>
    </div>
  )
}

function InstitutionStep({ draft, set, onNext }: StepProps) {
  const other = draft.institution === 'Other'
  const named = other ? draft.institutionOther.trim().length >= 3 : !!draft.institution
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
      {other && (
        <Field
          label="Name of your college or university"
          hint="Not on the list? Type it exactly as your enrolment letter does, so the review desk can confirm it."
        >
          <input
            className="input"
            value={draft.institutionOther}
            placeholder="e.g. Durban University of Technology"
            autoCapitalize="words"
            onChange={(e) => set({ institutionOther: e.target.value })}
          />
        </Field>
      )}
      <Field label="Student number">
        <input className="input" value={draft.studentNumber} placeholder="e.g. 220145678"
          inputMode="numeric" autoComplete="off"
          onChange={(e) => set({ studentNumber: e.target.value.replace(/\D/g, '').slice(0, 20) })} />
      </Field>
      <Button disabled={!named || !draft.studentNumber} onClick={onNext}>Continue</Button>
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

/*
 * The registration step, rebuilt.
 *
 * WHAT WAS WRONG
 *   Three faults, all reported from the phone as one: "it just says medical
 *   practitioner no matter which healthcare institution is chosen and it cannot
 *   be changed".
 *
 *   1. "Professional category" was a read-only text input. A greyed-out input
 *      looks like a picker that will not open, so it reads as broken rather than
 *      as decided. It also carried a DERIVED value - 'Medical practitioner' for a
 *      doctor, 'Nursing council' for a nurse - so the same box showed a role for
 *      one person and a regulator for another, under a label that named neither.
 *      It is now plain text, worded as the claim it is.
 *   2. "Regulatory body" started blank for everybody. A doctor had to choose
 *      HPCSA themselves even though the role already implies it, and a nurse's
 *      options were identical to a doctor's with no guidance. It now defaults
 *      from the role - HPCSA for a doctor or an allied professional, SANC for a
 *      nurse - and stays changeable, including for an overseas registration.
 *   3. There was no institution field at all, so a doctor reached the review desk
 *      with no practice recorded and the desk showed "Not provided" for the one
 *      thing it checks. It is asked for here now.
 *
 *   The default is applied only while the field is untouched. A reviewer's
 *   applicant who has already typed an international body keeps it.
 */

/** The body that most professionals in this category are registered with. */
function defaultRegistryBody(role: Role | null): string {
  if (role === 'NURSE') return 'SANC'
  if (role === 'DOCTOR' || role === 'ALLIED_HEALTH') return 'HPCSA'
  return ''
}

const REGISTRY_BODIES = [
  { id: 'HPCSA', label: 'HPCSA - Health Professions Council of South Africa',
    body: 'Doctors and allied health professionals' },
  { id: 'SANC', label: 'SANC - South African Nursing Council',
    body: 'Nurses and midwives' },
  { id: 'SAPC', label: 'SAPC - South African Pharmacy Council',
    body: 'Pharmacists' },
  { id: 'OTHER', label: 'Other or international body',
    body: 'A register outside South Africa' },
]

const CONTRACTIONS: Record<string, string> = {
  DOCTOR: 'Medical practitioner',
  NURSE: 'Registered nurse or midwife',
  ALLIED_HEALTH: 'Allied health professional',
}

function RegistrationStep({ draft, set, onNext }: StepProps) {
  const [bodyTouched, setBodyTouched] = useState(false)
  const suggested = defaultRegistryBody(draft.role)

  /*
   * Fill the regulator from the role, once, and only if the applicant has not
   * chosen for themselves. Doing it in an effect rather than in the select's
   * defaultValue keeps the draft the single source of truth: what Continue
   * submits is what the screen shows.
   */
  useEffect(() => {
    if (!bodyTouched && !draft.registryBody && suggested) set({ registryBody: suggested })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggested, bodyTouched, draft.registryBody])

  const claim = CONTRACTIONS[draft.role ?? ''] ?? 'Healthcare professional'

  return (
    <div className="stack gap-20">
      <div>
        <h1>Professional registration</h1>
        <p className="dim small mt-8">We verify this against the relevant regulatory register.</p>
      </div>

      <Field label="Institution or practice"
        hint="Where you work. The review desk checks your registration against this.">
        <input className="input" value={draft.institution} placeholder="e.g. King Edward VIII Hospital"
          autoCapitalize="words"
          onChange={(e) => set({ institution: e.target.value })} />
      </Field>

      <Field label="Regulatory body"
        hint={suggested && draft.registryBody === suggested
          ? `Chosen from your category. Change it if you are registered elsewhere.`
          : undefined}>
        <div className="stack gap-8">
          {REGISTRY_BODIES.map((r) => (
            <button key={r.id} className="chip chip--block" aria-pressed={draft.registryBody === r.id}
              style={{ padding: 13 }}
              onClick={() => { setBodyTouched(true); set({ registryBody: r.id }) }}>
              <span className="stack gap-2 grow">
                <span className="strong" style={{ color: 'var(--text)', fontSize: 14 }}>{r.label}</span>
                <span className="tiny faint">{r.body}</span>
              </span>
              <Icon.check className="chip__tick" width={17} height={17} data-on={draft.registryBody === r.id} />
            </button>
          ))}
        </div>
      </Field>

      <Field label="Registration number" hint="Stored encrypted and shown masked afterwards.">
        <input className="input mono" value={draft.registrationNumber} placeholder="MP0123456"
          onChange={(e) => set({ registrationNumber: e.target.value.toUpperCase() })} />
      </Field>

      {/* Information, not a control. A disabled input here read as a picker that
          would not open, which is what was reported. */}
      <div className="stack gap-4">
        <span className="label">Registering as</span>
        <span className="small dim">{claim}</span>
        <span className="tiny faint">
          This follows the category you chose and is decided by the review desk, not
          changed here.
        </span>
      </div>

      <Button
        disabled={!draft.registryBody || draft.registrationNumber.length < 4 || draft.institution.trim().length < 2}
        onClick={onNext}
      >
        Continue
      </Button>
    </div>
  )
}

function DocumentsStep({ draft, set, onNext }: StepProps) {
  const student = draft.intent === 'MEDICAL_TRAINING'

  /*
   * Each method asks for the thing it actually needs.
   *
   * All four used to fall through to "Upload student card", so choosing a university
   * email or an institutional confirmation still demanded a student card - which is
   * asking for evidence the user has just said they do not have. The method now
   * decides the label, the kind and whether a file is needed at all.
   */
  const method = draft.verificationMethod
  const kind =
    !student ? 'LICENSE'
    : method === 'ENROLMENT_LETTER' ? 'ENROLMENT_LETTER'
    : 'STUDENT_ID'

  const label =
    !student ? 'Professional credential'
    : method === 'UNIVERSITY_EMAIL' ? 'university email'
    : method === 'ENROLMENT_LETTER' ? 'enrolment letter'
    : method === 'INSTITUTION_CONFIRM' ? 'institution confirmation'
    : 'student card'

  // A university email and an institutional confirmation are proven by the desk
  // contacting the institution, not by a file. Neither needs an upload.
  const optional = student && ['UNIVERSITY_EMAIL', 'INSTITUTION_CONFIRM'].includes(method)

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
        <h1>{optional ? `Confirm your ${label}` : `Upload your ${label}`}</h1>
        <p className="dim small mt-8">
          {optional
            ? method === 'UNIVERSITY_EMAIL'
              ? 'Nothing to upload. The desk confirms enrolment with your university, using the address you signed up with.'
              : 'Nothing to upload. The desk contacts your institution to confirm enrolment.'
            : 'PDF, JPG or PNG. Maximum 10 MB.'}
        </p>
      </div>

      {!optional && (
      <label className="card card--flat center stack gap-10" style={{ padding: 30, cursor: 'pointer' }}>
        <Icon.doc width={26} height={26} style={{ color: 'var(--accent)', margin: '0 auto' }} />
        <div className="small strong">Choose a file</div>
        <div className="tiny faint">Encrypted before upload · no public URL is ever created</div>
        <input type="file" accept=".pdf,.jpg,.jpeg,.png" className="sr"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) add(f) }} />
      </label>
      )}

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
  /*
   * Uses the shared Sheet, not a hand-written overlay.
   *
   * The previous version was a plain div with `background: var(--bg)` - a token
   * that does not exist in this design system, so the panel rendered fully
   * transparent and the signup screen showed through the legal text. It also
   * had no drag-to-close. Sheet gives a solid `--ink-2` panel, the scrim, the
   * grab handle and the drag gesture, which is what every other sheet uses.
   */
  const title = kind === 'terms' ? TERMS_TITLE : kind === 'privacy' ? PRIVACY_TITLE : HEALTH_TITLE
  const version = kind === 'terms' ? TERMS_VERSION : kind === 'privacy' ? PRIVACY_VERSION : 'POPIA consent, s27'
  const sections: LegalBlock[] =
    kind === 'terms' ? TERMS_SECTIONS : kind === 'privacy' ? PRIVACY_SECTIONS : HEALTH_SECTIONS

  return (
    <Sheet onClose={onClose} title={title}>
      <div className="stack gap-14">
        <div className="tiny faint">{version}</div>
        {sections.map((b, i) => (
          <div className="stack gap-4" key={i}>
            {b.heading && <div className="small strong">{b.heading}</div>}
            <p className="small dim" style={{ lineHeight: 1.55 }}>{b.body}</p>
          </div>
        ))}
        <div className="mt-8">
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </Sheet>
  )
}
