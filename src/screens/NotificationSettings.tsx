import { useEffect, useState } from 'react'
import { Button, Card, FillIn, Metric } from '../components/ui'
import { NavBar } from '../components/shell'
import { useApp } from '../lib/app'
import { audit } from '../lib/store'
import {
  bridgeFacts, cancelDaily, loadNotifPrefs, notificationDiagnostics,
  notificationsAvailable, pickReminder, saveNotifPrefs, scheduleDaily,
  sendImmediateNotification, sendTestNotification,
  type NotifDiagnostics, type NotifPrefs,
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
  const [diag, setDiag] = useState<NotifDiagnostics | null>(null)

  /*
   * The bridge facts are read synchronously, during render. Everything
   * else on this card goes through the plugin, and the whole reason the
   * card exists is to describe a plugin that is not answering - so it
   * cannot depend on the plugin answering.
   */
  const facts = bridgeFacts()

  const refreshDiag = () => {
    setDiag(null)
    void notificationDiagnostics()
      .then(setDiag)
      .catch((e) => setMsg(`Diagnostics failed: ${e instanceof Error ? e.message : String(e)}`))
  }
  useEffect(() => {
    void notificationsAvailable().then(setAvailable)
    refreshDiag()
  }, [])

  const preview = pickReminder(s)

  /*
   * Always clear the busy flag.
   *
   * This used to be setBusy(true), await, setBusy(false) with nothing
   * guarding the middle. A native promise that rejects - or never
   * settles, which is what a permission dialog dismissed by tapping
   * outside it produces - skipped the final setBusy(false) and left the
   * time picker and the test button disabled. Navigating away and back
   * remounted the component and "fixed" it, which is what made the bug
   * look intermittent. The timeouts in lib/notifications.ts stop the
   * hang; the finally stops it mattering if one gets through.
   */
  const apply = async (next: NotifPrefs) => {
    setPrefs(next)
    saveNotifPrefs(next)
    setBusy(true); setMsg('')
    try {
      const ok = await scheduleDaily(next, s)
      if (!next.enabled) {
        setMsg('Reminders off.')
        audit('EXPERIENCE_CHANGED', 'SUCCESS', 'notifications=off')
        return
      }
      if (!ok) {
        const off = { ...next, enabled: false }
        setPrefs(off)
        saveNotifPrefs(off)
        setMsg('Android did not grant permission. Allow notifications for Synaptix in system settings, then switch this back on.')
        return
      }
      setMsg(`Scheduled daily at ${label(next)}.`)
      audit('EXPERIENCE_CHANGED', 'SUCCESS', `notifications=${label(next)}`)
    } catch (e) {
      setMsg(`Could not schedule it: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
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
              /* Not gated on `busy`. Rescheduling is idempotent and takes
                 milliseconds, and a disabled picker mid-write is how the
                 control came to feel like it only worked sometimes. */
              disabled={!prefs.enabled}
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
          {/*
            * Two tests, because "nothing arrived" has several causes that
            * look identical. The immediate one posts with no schedule at
            * all, so it exercises only the permission and the channel. The
            * timed one goes through AlarmManager. If the first appears and
            * the second does not, the fault is alarm delivery - battery
            * optimisation or refused exact alarms - not notifications.
            */}
          <Button
            disabled={busy || available === false}
            onClick={async () => {
              setBusy(true)
              try {
                const ok = await sendImmediateNotification(s)
                setMsg(ok
                  ? 'Posted now. It should already be in the shade - pull down to check.'
                  : 'Refused. See the diagnostics below.')
              } catch (e) {
                setMsg(`Refused: ${e instanceof Error ? e.message : String(e)}`)
              } finally {
                setBusy(false); refreshDiag()
              }
            }}
          >
            Show one right now
          </Button>
          <Button
            variant="ghost"
            disabled={busy || available === false}
            onClick={async () => {
              setBusy(true)
              try {
                const ok = await sendTestNotification(s)
                setMsg(ok
                  ? 'Scheduled for ten seconds from now.'
                  : 'Could not schedule it. See the diagnostics below.')
              } catch (e) {
                setMsg(`Could not schedule it: ${e instanceof Error ? e.message : String(e)}`)
              } finally {
                setBusy(false); refreshDiag()
              }
            }}
          >
            Test the timed path (10 seconds)
          </Button>
        </section>

        {busy && <p className="small faint">Working...</p>}
        {msg && <p className="small dim">{msg}</p>}

        <Button
          variant="quiet"
          onClick={() => { void cancelDaily().then(() => apply({ ...prefs, enabled: false })) }}
        >
          Cancel all reminders
        </Button>

        <section className="stack gap-10">
          <div className="row between">
            <div className="eyebrow">Diagnostics</div>
            <button className="btn btn--quiet btn--sm" onClick={refreshDiag}>Refresh</button>
          </div>
          <Card>
            {/* Synchronous: always true, always instant. */}
            <Metric label="Capacitor bridge" value={facts.capacitor ? 'present' : 'ABSENT'} />
            <Metric label="Platform" value={facts.platform} />
            <Metric label="Plugin on bridge" value={facts.pluginOnBridge ? 'yes' : 'NO'} />

            {/* Asynchronous: may legitimately be unavailable. */}
            {diag ? (
              <>
                <Metric label="Plugin answering" value={diag.pluginLoaded ? 'yes' : 'NO'} />
                <Metric label="Permission" value={diag.permission} />
                <Metric label="Channel" value={diag.channel} />
                <Metric label="Scheduled" value={diag.pending.length ? diag.pending.join(', ') : 'none'} />
                {diag.error && (
                  <p className="tiny mt-8" style={{ color: 'var(--urgent)' }}>{diag.error}</p>
                )}
              </>
            ) : <p className="tiny faint mt-8">Querying the plugin...</p>}

            <p className="tiny faint mt-12">
              Registered plugins: {facts.registered.length ? facts.registered.join(', ') : 'none'}
            </p>
            <p className="tiny faint mt-8">
              Permission must read granted, the channel must be present with an
              importance of 3 or more, and an enabled reminder should appear
              under Scheduled as 1001.
            </p>
          </Card>
        </section>

        <FillIn>
          <strong>To fill in:</strong> server-originated push for review-desk
          decisions, which needs Firebase Cloud Messaging and a device-token
          table. Scoped out for now - see docs/NOTIFICATIONS.md.
        </FillIn>
      </div>
    </div>
  )
}
