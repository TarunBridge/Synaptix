import { useEffect, useState } from 'react'
import { Button, Card, FillIn } from '../components/ui'
import { NavBar } from '../components/shell'
import { useApp } from '../lib/app'
import { audit } from '../lib/store'
import {
  cancelDaily, loadNotifPrefs, notificationsAvailable, pickReminder,
  saveNotifPrefs, scheduleDaily, sendTestNotification, type NotifPrefs,
} from '../lib/notifications'

/**
 * One reminder a day, one time of day.
 *
 * A per-type matrix was the alternative - training, scores, check-ins,
 * verification, each with a switch. Four controls governing one message a
 * day is a settings screen pretending to be a feature, and every extra
 * switch is another state to test. The message itself adapts to the
 * account instead: see pickReminder() in lib/notifications.ts.
 */
export default function NotificationSettings() {
  const s = useApp()
  const [prefs, setPrefs] = useState<NotifPrefs>(loadNotifPrefs)
  const [available, setAvailable] = useState<boolean | null>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { void notificationsAvailable().then(setAvailable) }, [])

  const preview = pickReminder(s)

  const apply = async (next: NotifPrefs) => {
    setPrefs(next)
    saveNotifPrefs(next)
    setBusy(true); setMsg('')
    const ok = await scheduleDaily(next, s)
    setBusy(false)
    if (!next.enabled) { setMsg('Reminders off.'); audit('EXPERIENCE_CHANGED', 'SUCCESS', 'notifications=off'); return }
    if (!ok) {
      setMsg('Android refused the permission. Enable notifications for Synaptix in system settings.')
      setPrefs({ ...next, enabled: false })
      saveNotifPrefs({ ...next, enabled: false })
      return
    }
    setMsg(`Scheduled daily at ${label(next)}.`)
    audit('EXPERIENCE_CHANGED', 'SUCCESS', `notifications=${label(next)}`)
  }

  const label = (p: NotifPrefs) =>
    `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`

  return (
    <div className="screen">
      <NavBar title="Reminders" />
      <div className="stack gap-20">

        <Card className="card--quiet">
          <p className="small dim">
            One reminder a day, scheduled on this device. Nothing is sent to a
            server and nothing about your health leaves the phone to produce it.
          </p>
        </Card>

        {available === false && (
          <Card className="card--urgent">
            <div className="tiny" style={{ color: 'var(--urgent)' }}>
              Reminders need the installed app. A browser cannot schedule them.
            </div>
          </Card>
        )}

        <Card style={{ padding: '2px 16px' }}>
          <button
            type="button"
            className="listrow listrow--toggle"
            role="switch"
            aria-checked={prefs.enabled}
            disabled={busy || available === false}
            onClick={() => void apply({ ...prefs, enabled: !prefs.enabled })}
          >
            <span className="grow stack gap-2" style={{ paddingRight: 12 }}>
              <span className="small strong">Daily reminder</span>
              <span className="tiny faint">
                {s.identity?.experience === 'MEDICAL_TRAINEE'
                  ? 'A nudge to train, and how close you are to your best'
                  : 'A check-in, and a way back to your calm tools'}
              </span>
            </span>
            <span className="switch" aria-hidden="true" data-on={prefs.enabled} />
          </button>
        </Card>

        <section className="stack gap-10">
          <div className="eyebrow">Time of day</div>
          <Card>
            <input
              className="input"
              type="time"
              value={label(prefs)}
              disabled={!prefs.enabled || busy}
              onChange={(e) => {
                const [h, m] = e.target.value.split(':').map(Number)
                if (Number.isFinite(h) && Number.isFinite(m)) {
                  void apply({ ...prefs, hour: h, minute: m })
                }
              }}
            />
            <p className="tiny faint mt-8">
              Repeats every day at this time. Changing it reschedules immediately.
            </p>
          </Card>
        </section>

        <section className="stack gap-10">
          <div className="eyebrow">What it will say today</div>
          {/*
            * The text is chosen when the reminder is scheduled, not when it
            * fires, because a local notification carries fixed content. The
            * app reschedules on every launch, so this preview is what would
            * arrive if the reminder fired now.
            */}
          <Card>
            <div className="small strong">{preview.title}</div>
            <div className="tiny dim mt-4">{preview.body}</div>
            <div className="tiny faint mt-12">Opens {preview.route.replace('#', '')}</div>
          </Card>
          <Button
            variant="ghost"
            disabled={busy || available === false}
            onClick={async () => {
              setBusy(true)
              const ok = await sendTestNotification(s)
              setBusy(false)
              setMsg(ok
                ? 'Test reminder will arrive in about ten seconds. Leave the app to see it.'
                : 'Could not send it. Check notification permission for Synaptix.')
            }}
          >
            Send a test now
          </Button>
        </section>

        {msg && <p className="small dim">{msg}</p>}

        <Button
          variant="quiet"
          onClick={() => { void cancelDaily(); void apply({ ...prefs, enabled: false }) }}
        >
          Cancel all reminders
        </Button>

        <FillIn>
          <strong>To fill in:</strong> server-originated push for review-desk
          decisions, which needs Firebase Cloud Messaging and a device-token
          table. Scoped out for now - see docs/NOTIFICATIONS.md.
        </FillIn>
      </div>
    </div>
  )
}
