import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PhoneShell } from '../components/shell'
import { Icon } from '../components/ui'
import { store } from '../lib/store'
import { resetPrefs } from '../lib/theme'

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

  useEffect(() => {
    const done: string[] = []

    if (only === 'theme') {
      resetPrefs()
      done.push('Display settings')
    } else {
      store.reset()
      done.push('Account, health vault, training and audit trail')
      if (keep !== 'theme') {
        resetPrefs()
        done.push('Display settings')
      }
    }

    setCleared(done)
    const t = setTimeout(() => nav('/', { replace: true }), 1100)
    return () => clearTimeout(t)
  }, [keep, only, nav])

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
