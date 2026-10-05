// ─────────────────────────────────────────────────────────────
// Real authenticator-app (TOTP) enrolment, backed by Supabase MFA.
//
// Flow:
//   1. enrollTotp()  → Supabase returns a QR (SVG data URL) + a secret.
//                      The factor exists but is UNVERIFIED and grants nothing.
//   2. The user scans the QR (or types the secret) into Google Authenticator,
//      Authy, 1Password, etc.
//   3. verifyTotp(factorId, code) → proves the user really holds the seed.
//      Only now does the factor become active and usable for AAL2 step-up.
//
// An unverified factor is deliberately cleaned up on cancel, so a half-finished
// setup never lingers on the account looking like protection that isn't there.
// ─────────────────────────────────────────────────────────────

import { useEffect, useRef, useState } from 'react'
import { Button, Card, Sheet } from '../components/ui'
import { enrollTotp, verifyTotp, unenrollTotp, type TotpEnrollment } from '../lib/auth/supabaseAuth'
import { audit } from '../lib/store'
import { useAction } from '../lib/useAction'

export function TotpSetupSheet({ onClose, onDone }: {
  onClose: () => void
  /** Called once the factor is verified and active. */
  onDone: () => void
}) {
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [err, setErr] = useState('')
  const [code, setCode] = useState('')
  const { busy, run } = useAction()
  const [copied, setCopied] = useState(false)
  const started = useRef(false)

  // Start enrolment once on mount (StrictMode double-invoke guarded).
  useEffect(() => {
    if (started.current) return
    started.current = true
    enrollTotp()
      .then((r) => {
        if (r.ok) setEnrollment(r.enrollment)
        else setErr(r.error)
      })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
  }, [])

  const cancel = async () => {
    // Don't leave an unverified factor behind.
    if (enrollment) { try { await unenrollTotp(enrollment.factorId) } catch { /* best effort */ } }
    onClose()
  }

  const submit = (value: string = code) => run(async () => {
    const digits = value.replace(/\D/g, '')
    if (!enrollment || digits.length !== 6) return
    setErr('')
    const r = await verifyTotp(enrollment.factorId, digits)
    if (r.ok) {
      audit('MFA_ENABLED', 'SUCCESS', 'AUTHENTICATOR')
      onDone()
      return
    }
    audit('MFA_ENABLED', 'FAILURE', 'AUTHENTICATOR')
    setErr(r.error)
    setCode('')
  })

  const copySecret = async () => {
    if (!enrollment) return
    try {
      await navigator.clipboard.writeText(enrollment.secret)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch { /* clipboard unavailable */ }
  }

  return (
    <Sheet onClose={cancel} title="Add authenticator app">
      {!enrollment && !err && (
        <p className="small dim">Preparing your secure key…</p>
      )}

      {err && !enrollment && (
        <>
          <p className="small" style={{ color: 'var(--urgent)' }}>{err}</p>
          <div className="mt-16"><Button variant="ghost" onClick={cancel}>Close</Button></div>
        </>
      )}

      {enrollment && (
        <div className="stack gap-16">
          <p className="small dim">
            Scan this with Google Authenticator, Authy or 1Password, then enter the
            6-digit code it shows.
          </p>

          {/* Supabase returns an SVG data URL. White plate keeps it scannable in dark mode. */}
          <div className="center">
            <img
              src={enrollment.qr}
              alt="TOTP QR code"
              width={196}
              height={196}
              style={{ background: '#fff', padding: 12, borderRadius: 12, display: 'block', margin: '0 auto' }}
            />
          </div>

          <Card className="card--quiet stack gap-8">
            <div className="tiny faint">Can't scan? Enter this key manually.</div>
            <div className="mono small" style={{ wordBreak: 'break-all', lineHeight: 1.5 }}>
              {enrollment.secret}
            </div>
            <Button size="sm" variant="ghost" onClick={copySecret}>
              {copied ? 'Copied' : 'Copy key'}
            </Button>
          </Card>

          <div className="stack gap-8">
            <label className="tiny faint" htmlFor="totp-code">6-digit code</label>
            <input
              id="totp-code"
              className="input mono"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              placeholder="000000"
              value={code}
              // maxLength is 12, not 6, deliberately. Google Authenticator
              // copies the code formatted as "855 636"; with maxLength={6}
              // the browser clamped that to "855 63" BEFORE this handler
              // ran, so stripping non-digits left five and Activate could
              // never enable. Take the wider string, then strip.
              onChange={(e) => {
                setErr('')
                const digits = e.target.value.replace(/\D/g, '').slice(0, 6)
                setCode(digits)
                if (digits.length === 6) void submit(digits)
              }}
              onKeyDown={(e) => { if (e.key === 'Enter') void submit(code) }}
              style={{ letterSpacing: 6, textAlign: 'center', fontSize: 20 }}
            />
          </div>

          {err && <div className="tiny" style={{ color: 'var(--urgent)' }}>{err}</div>}

          <div className="stack gap-10">
            <Button disabled={code.length !== 6 || busy} onClick={() => submit(code)}>
              {busy ? 'Verifying…' : 'Activate'}
            </Button>
            <Button variant="quiet" onClick={cancel}>Cancel</Button>
          </div>

          <p className="tiny faint">
            The code changes every 30 seconds. Synaptix never stores it — only the
            shared secret, held server-side and never exposed again after this screen.
          </p>
        </div>
      )}
    </Sheet>
  )
}
