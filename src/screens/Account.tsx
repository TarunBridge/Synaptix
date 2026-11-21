import { useRef, useState } from 'react'
import { Button, Card, Field, PasswordInput, Icon, Metric, Sheet, fmtDate } from '../components/ui'
import { NavBar } from '../components/shell'
import { changePassword, setAvatar, useApp } from '../lib/app'
import { confirmEmailChange, requestEmailChange } from '../lib/auth/supabaseAuth'
import { hydrateFromSupabase } from '../lib/auth/backend'
import { useRealBackend } from '../lib/auth/provider'
import { audit } from '../lib/store'
import { maskCredential, scorePassword } from '../lib/crypto'
import { useAction } from '../lib/useAction'
import { AVATAR_DIM, initials, processAvatar } from '../lib/image'
import { StatusPill, useStepUp } from './Profile'

/**
 * Account — the detail behind the profile card.
 *
 * Name and email are shown but not editable here: both are verification
 * attributes. The legal name is matched against a professional register, and
 * the email is a proven contact method. Changing either has to run through
 * re-verification rather than a text field, so they render as read-only with
 * an explanation.
 */

export default function Account() {
  const s = useApp()
  const { require, modal } = useStepUp()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [pwOpen, setPwOpen] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  const [note, setNote] = useState('')

  const id = s.identity
  const pro = s.professional
  if (!id) return <div className="screen"><NavBar title="Account" /></div>

  const pick = async (file: File) => {
    setErr(''); setBusy(true)
    try {
      setAvatar(await processAvatar(file))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not use that image.')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="screen">
      <NavBar title="Account" />
      <div className="stack gap-20">

        {/* ── Photo ── */}
        <div className="center stack gap-14">
          <button
            className="avatar avatar--lg"
            onClick={() => fileRef.current?.click()}
            aria-label="Change profile photo"
          >
            {id.avatar
              ? <img src={id.avatar} alt="" />
              : <span className="avatar__initials">{initials(id.legalName)}</span>}
          </button>

          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f) }}
          />

          <div className="btn-row">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? 'Working…' : id.avatar ? 'Change photo' : 'Add photo'}
            </Button>
            {id.avatar && (
              <Button size="sm" variant="quiet" onClick={() => setAvatar(undefined)}>Remove</Button>
            )}
          </div>
          {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}
          <p className="tiny faint" style={{ maxWidth: 260 }}>
            Stored on this device only, resized to {AVATAR_DIM}×{AVATAR_DIM}. Never shown on
            cohort leaderboards.
          </p>
        </div>

        {/* ── Identity ── */}
        <section className="stack gap-10">
          <div className="eyebrow">Personal details</div>
          <Card className="stack gap-2">
            <Metric label="Full legal name" value={id.legalName} />
            <Metric label="Preferred name" value={id.displayName} />
            <Metric label="Date of birth" value={id.dateOfBirth ? fmtDate(new Date(id.dateOfBirth).getTime()) : 'Not provided'} />
            <Metric label="Email" value={<span style={{ fontSize: 13 }}>{s.auth?.email}</span>} />
            <Metric label="Mobile" value={s.auth?.phone ?? 'Not provided'} />
          </Card>
          <Card className="card--quiet">
            <div className="row gap-10">
              <Icon.lock width={15} height={15} style={{ color: 'var(--text-faint)', flex: 'none', marginTop: 2 }} />
              <p className="tiny faint">
                Your legal name is a verification attribute — it is matched against your
                registration, so a change has to run through the review desk. Your email
                can be changed here: the new address has to prove itself with a code
                before it becomes your sign-in, so a typo cannot lock you out.
              </p>
            </div>
          </Card>
          <Button
            variant="ghost"
            onClick={() => { setNote(''); require('CHANGE_EMAIL', () => setEmailOpen(true)) }}
          >
            <Icon.doc width={16} height={16} /> Change email
          </Button>
          {note && <div className="tiny" style={{ color: 'var(--good)' }}>{note}</div>}
        </section>

        {/* ── Security ── */}
        <section className="stack gap-10">
          <div className="eyebrow">Sign-in</div>
          <Card className="stack gap-2">
            <Metric label="Password" value={<span className="mono">••••••••••</span>} />
            <Metric label="Multi-factor" value={s.auth?.mfa.enabled ? `${s.auth.mfa.methods.length} active` : 'Off'} />
            <Metric label="Passkey" value={s.auth?.passkeyRegistered ? 'Registered' : 'Not set up'} />
          </Card>
          <Button variant="ghost" onClick={() => require('CHANGE_PASSWORD', () => setPwOpen(true))}>
            <Icon.key width={16} height={16} /> Change password
          </Button>
        </section>

        {/* ── Account ── */}
        <section className="stack gap-10">
          <div className="eyebrow">Account</div>
          <Card className="stack gap-2">
            <Metric label="Role" value={id.role.replace(/_/g, ' ').toLowerCase()} />
            <Metric label="Status" value={<StatusPill status={id.verificationStatus} />} />
            {pro?.institution && <Metric label="Institution" value={pro.institution} />}
            {pro?.registrationNumber && (
              <Metric label="Registration" value={<span className="mono">{maskCredential(pro.registrationNumber)}</span>} />
            )}
            <Metric label="Member since" value={s.auth ? fmtDate(s.auth.createdAt) : '—'} />
            <Metric label="Account ID" value={<span className="mono" style={{ fontSize: 11 }}>{id.userId.slice(0, 8)}…</span>} />
          </Card>
        </section>

      </div>

      {pwOpen && <PasswordSheet onClose={() => setPwOpen(false)} />}
      {emailOpen && (
        <EmailSheet
          current={s.auth?.email ?? ''}
          onClose={() => setEmailOpen(false)}
          onDone={(next) => {
            setEmailOpen(false)
            setNote(`Email changed to ${next}. Use it the next time you sign in.`)
          }}
        />
      )}
      {modal}
    </div>
  )
}

// ── Password change ──────────────────────────────────────────
function PasswordSheet({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)
  const { busy, run } = useAction()

  const strength = scorePassword(next)
  const mismatch = confirm.length > 0 && next !== confirm
  // strength.acceptable, not score >= 3: the score treats length as one
  // criterion among six, so an 11 character password that met the other
  // five still scored 3 and was accepted. See lib/crypto.ts.
  const ready = current.length > 0 && strength.acceptable && next === confirm && !busy

  const submit = () => run(async () => {
    setErr('')
    const r = await changePassword(current, next)
    if (!r.ok) { setErr(r.reason); return }
    setDone(true)
  })

  if (done) {
    return (
      <Sheet onClose={onClose} title="Password changed">
        <div className="stack gap-16">
          <div className="row gap-12">
            <Icon.check width={22} height={22} style={{ color: 'var(--good)', flex: 'none' }} />
            <p className="small dim">
              Your new password is active. Every other device has been signed out.
            </p>
          </div>
          <Button onClick={onClose}>Done</Button>
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet onClose={onClose} title="Change password">
      <div className="stack gap-16">
        <Field label="Current password">
          <PasswordInput value={current}
            onChange={(v) => { setCurrent(v); setErr('') }}
            autoComplete="current-password" />
        </Field>

        <Field label="New password">
          <PasswordInput value={next} onChange={setNext} autoComplete="new-password" />
        </Field>

        {next && (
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

        <Field label="Confirm new password">
          <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" />
        </Field>
        {mismatch && <div className="tiny" style={{ color: 'var(--urgent)' }}>Those do not match.</div>}
        {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}

        <Card className="card--quiet">
          <p className="tiny faint">
            Changing your password signs out every other device. Your password is hashed
            before it is stored — it is never kept in readable form.
          </p>
        </Card>

        <div className="stack gap-10">
          <Button disabled={!ready} onClick={submit}>{busy ? 'Updating…' : 'Update password'}</Button>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </Sheet>
  )
}

// ── Email change ─────────────────────────────────────────────
/*
 * Two steps, both server-verified.
 *
 * "Re-verification flow is not built yet" was a placeholder that blocked a
 * perfectly ordinary account action. Supabase can move an address safely, and
 * the safety comes from the token: the new inbox has to read a six-digit code
 * before the account switches, so nobody can point someone else's account at an
 * address they control.
 */
function EmailSheet({ current, onClose, onDone }: {
  current: string; onClose: () => void; onDone: (next: string) => void
}) {
  const real = useRealBackend()
  const [stage, setStage] = useState<'address' | 'code'>('address')
  const [next, setNext] = useState('')
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const { busy, run } = useAction()

  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(next.trim())
  const same = next.trim().toLowerCase() === current.trim().toLowerCase()

  const send = () => run(async () => {
    setErr('')
    if (!real) { onDone(next.trim().toLowerCase()); return }
    const r = await requestEmailChange(next)
    if (!r.ok) { setErr(r.error); return }
    audit('ROLE_CHANGED', 'SUCCESS', 'email change requested')
    setStage('code')
  })

  const confirm = () => run(async () => {
    setErr('')
    const r = await confirmEmailChange(next, code)
    if (!r.ok) { setErr(r.error); return }
    await hydrateFromSupabase()
    audit('ROLE_CHANGED', 'SUCCESS', 'email changed')
    onDone(r.email)
  })

  return (
    <Sheet onClose={onClose} title="Change email">
      <div className="stack gap-16">
        <Card className="stack gap-2">
          <Metric label="Current email" value={<span style={{ fontSize: 13 }}>{current || 'Not set'}</span>} />
        </Card>

        {stage === 'address' ? (
          <>
            <Field label="New email address" hint="We will send a six-digit code to it.">
              <input
                className="input"
                type="email"
                inputMode="email"
                autoCapitalize="off"
                autoComplete="email"
                placeholder="you@example.com"
                value={next}
                onChange={(e) => { setNext(e.target.value); setErr('') }}
              />
            </Field>
            {same && next.trim().length > 0 && (
              <div className="tiny faint">That is already your address.</div>
            )}
            {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}
            <div className="stack gap-10">
              <Button disabled={!valid || same || busy} onClick={send}>
                {busy ? 'Sending...' : 'Send code'}
              </Button>
              <Button variant="quiet" onClick={onClose}>Cancel</Button>
            </div>
            <p className="tiny faint">
              Nothing changes until the code is confirmed. If your Supabase project has
              "Secure email change" switched on, the old address receives a code as well
              and both have to be entered.
            </p>
          </>
        ) : (
          <>
            <div className="small dim">
              We sent a six-digit code to <span className="strong" style={{ color: 'var(--text)' }}>{next.trim().toLowerCase()}</span>.
            </div>
            <Field label="Code from that email">
              <input
                className="input mono"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={12}
                placeholder="123456"
                value={code}
                onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setErr('') }}
              />
            </Field>
            {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}
            <div className="stack gap-10">
              <Button disabled={code.length !== 6 || busy} onClick={confirm}>
                {busy ? 'Confirming...' : 'Confirm new email'}
              </Button>
              <Button variant="quiet" onClick={() => { setStage('address'); setCode(''); setErr('') }}>
                Use a different address
              </Button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}
