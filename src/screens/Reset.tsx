import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PhoneShell } from '../components/shell'
import { Icon } from '../components/ui'
import { store } from '../lib/store'
import { resetPrefs } from '../lib/theme'
import { useRealBackend } from '../lib/auth/provider'
import { signOut as sbSignOut } from '../lib/auth/supabaseAuth'

/**
 * Test-data reset, reachable at #/reset without opening DevTools.
 *
 *   #/reset              wipe everything, back to first launch
 *   #/reset?keep=theme   wipe the account and health data, keep display settings
 *   #/reset?only=theme   reset display settings only, keep the account
 *
 * PROTOTYPE TOOL. Remove this route before any build that reaches a real
 * user — it destroys data with no confirmation and no authentication.
 */
export default function Reset() {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [cleared, setCleared] = useState<string[]>([])

  const keep = params.get('keep')
  const only = params.get('only')

  const real = useRealBackend()

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      const done: string[] = []

      if (only === 'theme') {
        resetPrefs()
        done.push('Display settings')
      } else {
        // Clearing localStorage alone left the SUPABASE session alive in its
        // own storage key, so the next screen re-hydrated it and silently
        // signed the user back in — as a PATIENT, because the freshly wiped
        // store had no role. Kill the server session first.
        if (real) {
          try { await sbSignOut() } catch { /* offline — local wipe still applies */ }
          done.push('Signed out of Supabase')
        }
        store.reset()
        done.push('Account, health vault, training and audit trail')
        if (keep !== 'theme') {
          resetPrefs()
          done.push('Display settings')
        }
      }

      if (cancelled) return
      setCleared(done)
      setTimeout(() => nav('/', { replace: true }), 1100)
    }
    void run()
    return () => { cancelled = true }
  }, [keep, only, nav, real])

  return (
    <div className="stage">
      <PhoneShell experience="PATIENT">
        <div className="viewport">
          <div className="screen stack gap-20 center" style={{ paddingTop: 150 }}>
            <Icon.check width={40} height={40} style={{ color: 'var(--good)', margin: '0 auto' }} />
            <h2>Reset</h2>
            <div className="stack gap-6">
              {cleared.map((c) => <div key={c} className="small dim">{c}</div>)}
            </div>
            <p className="tiny faint mt-16">Returning to first launch…</p>
          </div>
        </div>
      </PhoneShell>
    </div>
  )
}
