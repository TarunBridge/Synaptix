import { useRef, useState } from 'react'
import { Button, Card, Field, Icon, Metric, Sheet, fmtDate, FillIn } from '../components/ui'
import { NavBar } from '../components/shell'
import { changePassword, setAvatar, useApp } from '../lib/app'
import { maskCredential, scorePassword } from '../lib/crypto'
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

const MAX_DIM = 256          // stored avatar edge length
const JPEG_QUALITY = 0.82

/** Centre-crops to a square and down-scales, so localStorage isn't filled with a 4 MB photo. */
function processAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      const side = Math.min(img.width, img.height)
      const sx = (img.width - side) / 2
      const sy = (img.height - side) / 2
      const canvas = document.createElement('canvas')
      canvas.width = MAX_DIM
      canvas.height = MAX_DIM
      const ctx = canvas.getContext('2d')
      if (!ctx) { reject(new Error('canvas unavailable')); return }
      ctx.drawImage(img, sx, sy, side, side, 0, 0, MAX_DIM, MAX_DIM)
      resolve(canvas.toDataURL('image/jpeg', JPEG_QUALITY))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('could not read image')) }
    img.src = url
  })
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'U'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export default function Account() {
  const s = useApp()
  const { require, modal } = useStepUp()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [pwOpen, setPwOpen] = useState(false)

  const id = s.identity
  const pro = s.professional
  if (!id) return <div className="screen"><NavBar title="Account" /></div>

  const pick = async (file: File) => {
    setErr(''); setBusy(true)
    try {
      if (!file.type.startsWith('image/')) throw new Error('Choose an image file.')
      if (file.size > 12 * 1024 * 1024) throw new Error('That image is larger than 12 MB.')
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
            <span className="avatar__edit"><Icon.spark width={13} height={13} /></span>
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
            Stored on this device only, resized to {MAX_DIM}×{MAX_DIM}. Never shown on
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
                Your name and email are verification attributes — the name is matched
                against your registration, the email is a proven contact method. Changing
                either runs through re-verification rather than an edit field.
              </p>
            </div>
          </Card>
          <Button
            variant="ghost"
            onClick={() => require('CHANGE_EMAIL', () => setErr('Re-verification flow is not built yet — see open items.'))}
          >
            Request a change
          </Button>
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
            <Metric label="Experience" value={id.experience === 'PATIENT' ? 'Patient' : 'Medical Trainee'} />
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

        <FillIn>
          <strong>To fill in:</strong> where profile photos live in production — they are
          personal data and belong in private object storage with the same controls as
          credential documents, not in the identity record. Also the name/email
          re-verification flow.
        </FillIn>
      </div>

      {pwOpen && <PasswordSheet onClose={() => setPwOpen(false)} />}
      {modal}
    </div>
  )
}

// ── Password change ──────────────────────────────────────────
function PasswordSheet({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const strength = scorePassword(next)
  const mismatch = confirm.length > 0 && next !== confirm
  const ready = current.length > 0 && strength.score >= 3 && next === confirm && !busy

  const submit = async () => {
    setBusy(true); setErr('')
    const r = await changePassword(current, next)
    setBusy(false)
    if (!r.ok) { setErr(r.reason); return }
    setDone(true)
  }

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
          <input className="input" type="password" autoComplete="current-password"
            value={current} onChange={(e) => { setCurrent(e.target.value); setErr('') }} />
        </Field>

        <Field label="New password">
          <div style={{ position: 'relative' }}>
            <input className="input" type={show ? 'text' : 'password'} autoComplete="new-password"
              style={{ paddingRight: 62 }} value={next} onChange={(e) => setNext(e.target.value)} />
            <button className="btn btn--quiet btn--sm" style={{ position: 'absolute', right: 6, top: 6 }}
              onClick={() => setShow((v) => !v)}>{show ? 'Hide' : 'Show'}</button>
          </div>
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
          <input className="input" type={show ? 'text' : 'password'} autoComplete="new-password"
            value={confirm} onChange={(e) => setConfirm(e.target.value)} />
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
