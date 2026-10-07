// ─────────────────────────────────────────────────────────────
// Daily reminders.
//
// LOCAL notifications, not push. The device schedules and fires these
// itself, so there is no Firebase project, no server, no device-token
// table and no cost - and they work with no connection. Everything the
// app currently needs to say is a reminder on a timer, which is exactly
// what a local notification is for.
//
// Push (FCM) would only be required for messages the SERVER has to
// originate: "your verification was approved", "a new application
// reached the review desk". Those are listed as a seam in
// docs/NOTIFICATIONS.md rather than half-built here.
//
// The plugin is imported lazily, so a browser used during development
// loads the app rather than failing on a missing native bridge.
// ─────────────────────────────────────────────────────────────

import { isNative } from './platform'
import type { AppState } from './types'
import { outOfRange } from '../screens/PatientHome'

const KEY = 'synaptix.notifications.v1'

/** One daily reminder, one time. Per-type toggles were considered and
 *  rejected: four switches to govern one message a day is a settings
 *  screen pretending to be a feature. */
export interface NotifPrefs {
  enabled: boolean
  /** 24-hour local time. */
  hour: number
  minute: number
}

export const DEFAULT_NOTIF_PREFS: NotifPrefs = { enabled: false, hour: 19, minute: 0 }

/** Fixed id, so rescheduling replaces rather than stacks. */
const DAILY_ID = 1001

export function loadNotifPrefs(): NotifPrefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...DEFAULT_NOTIF_PREFS, ...JSON.parse(raw) }
  } catch { /* corrupt - fall through */ }
  return { ...DEFAULT_NOTIF_PREFS }
}

export function saveNotifPrefs(p: NotifPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* quota */ }
}

type Plugin = {
  requestPermissions: () => Promise<{ display: string }>
  checkPermissions: () => Promise<{ display: string }>
  schedule: (o: unknown) => Promise<unknown>
  cancel: (o: { notifications: { id: number }[] }) => Promise<void>
  createChannel?: (o: unknown) => Promise<void>
  listChannels?: () => Promise<{ channels: { id: string; importance: number }[] }>
  getPending: () => Promise<{ notifications: { id: number }[] }>
  addListener: (e: string, cb: (x: { notification: { extra?: { route?: string } } }) => void) => Promise<unknown>
}

/** Last native error, surfaced in the diagnostics card. */
let lastError = ''
export function lastNotificationError(): string { return lastError }

let plugin: Plugin | null = null
let loaded = false

/*
 * Never await a native promise unguarded.
 *
 * Capacitor bridges a JS promise to an Android callback. If the callback
 * is not delivered - the permission dialog dismissed by tapping outside
 * it, the activity recreated mid-call, the plugin refusing silently - the
 * promise never settles, and any UI that set a busy flag before awaiting
 * it stays disabled until the screen is remounted. That is exactly how
 * the Reminders screen ended up with a dead time picker and a greyed-out
 * test button that came back only after navigating away.
 */
function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false
    const t = setTimeout(() => { if (!settled) { settled = true; resolve(fallback) } }, ms)
    p.then((v) => { if (!settled) { settled = true; clearTimeout(t); resolve(v) } })
     .catch(() => { if (!settled) { settled = true; clearTimeout(t); resolve(fallback) } })
  })
}

/**
 * Reads the plugin straight off the Capacitor bridge.
 *
 * The first version did `await import('@capacitor/local-notifications')`,
 * which in a Capacitor WebView is a lazy chunk fetched over
 * https://localhost. When that request stalls the promise never settles -
 * and since load() is awaited by every function in this file, the whole
 * feature wedged: diagnostics stuck on "Checking...", every button stuck
 * on "Working...", Cancel all reminders doing nothing. One unguarded
 * await, four dead controls.
 *
 * On a native build the plugin is already registered on
 * window.Capacitor.Plugins by the bridge, so there is nothing to fetch
 * and nothing to wait for. The dynamic import is kept only as the
 * fallback for a browser during development, and it is raced against a
 * timeout so it can never hang again.
 */
function fromBridge(): Plugin | null {
  const w = window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }
  const p = w.Capacitor?.Plugins?.LocalNotifications
  return (p ?? null) as Plugin | null
}

async function load(): Promise<Plugin | null> {
  if (loaded) return plugin
  if (!isNative()) { loaded = true; return null }

  const direct = fromBridge()
  if (direct) {
    plugin = direct
  } else {
    try {
      // 5s ceiling: a chunk that has not arrived by then is not arriving.
      const mod = await withTimeout(
        import('@capacitor/local-notifications'),
        5000,
        null as unknown as typeof import('@capacitor/local-notifications'),
      )
      plugin = (mod?.LocalNotifications ?? null) as Plugin | null
      if (!plugin) lastError = 'plugin module did not load (chunk fetch timed out)'
    } catch (e) {
      lastError = `plugin load: ${e instanceof Error ? e.message : String(e)}`
      plugin = null
    }
  }

  // Only latch success. A failed attempt used to poison the flag, so every
  // later call returned null without retrying - the feature stayed broken
  // for the rest of the session even once the cause had passed.
  if (plugin) loaded = true

  if (plugin) {
    // Android 8+ requires a channel before anything will appear. Without
    // one the schedule call succeeds and nothing is ever displayed, which
    // is a miserable thing to debug.
    try {
      await withTimeout(plugin.createChannel?.({
        id: 'synaptix-daily',
        name: 'Daily reminders',
        description: 'Training nudges and check-ins',
        importance: 4,
        visibility: 1,
      }) ?? Promise.resolve(), 4000, undefined)
    } catch (e) {
      lastError = `createChannel: ${e instanceof Error ? e.message : String(e)}`
    }
  }
  return plugin
}

/**
 * What the bridge says, with no promises involved.
 *
 * Every async path can hang; this one cannot, so the diagnostics card
 * always has something truthful to show even when the plugin is wedged.
 */
export interface BridgeFacts {
  capacitor: boolean
  platform: string
  native: boolean
  pluginOnBridge: boolean
  registered: string[]
}

export function bridgeFacts(): BridgeFacts {
  const w = window as unknown as {
    Capacitor?: {
      getPlatform?: () => string
      isNativePlatform?: () => boolean
      Plugins?: Record<string, unknown>
    }
  }
  const c = w.Capacitor
  return {
    capacitor: !!c,
    platform: c?.getPlatform?.() ?? 'none',
    native: !!c?.isNativePlatform?.(),
    pluginOnBridge: !!c?.Plugins?.LocalNotifications,
    registered: Object.keys(c?.Plugins ?? {}).sort(),
  }
}

/**
 * Everything needed to tell which stage is failing, in one object.
 *
 * "Nothing arrived" has at least four causes that look identical from
 * the outside: the plugin is not loaded, the permission is denied, the
 * channel is missing or muted, or the alarm was scheduled and the system
 * has not fired it yet. Reporting all four removes the guesswork.
 */
export interface NotifDiagnostics {
  native: boolean
  pluginLoaded: boolean
  permission: string
  channel: string
  pending: number[]
  error: string
  facts: BridgeFacts
}

export async function notificationDiagnostics(): Promise<NotifDiagnostics> {
  const facts = bridgeFacts()
  const native = facts.native
  // Bounded, because the whole point of this function is to report a
  // wedged plugin - it must not wedge alongside it.
  const p = await withTimeout(load(), 6000, null)
  if (!p) {
    return {
      native, pluginLoaded: false, permission: 'unknown', channel: 'unknown',
      pending: [], error: lastError || 'plugin unavailable', facts,
    }
  }
  const perm = await withTimeout(p.checkPermissions(), 4000, { display: 'timed out' })
  const chans = await withTimeout(
    p.listChannels?.() ?? Promise.resolve({ channels: [] }), 4000, { channels: [] },
  )
  const pend = await withTimeout(p.getPending(), 4000, { notifications: [] })
  const mine = chans.channels.find((c) => c.id === 'synaptix-daily')
  return {
    native,
    pluginLoaded: true,
    permission: perm.display,
    channel: mine ? `present, importance ${mine.importance}` : 'missing',
    pending: pend.notifications.map((n) => n.id),
    error: lastError,
    facts,
  }
}

/**
 * Posts a notification with NO schedule, so it displays immediately.
 *
 * This bypasses AlarmManager entirely. If this one appears and the timed
 * test does not, the fault is alarm delivery - battery optimisation, or
 * exact alarms being refused. If neither appears, it is the permission
 * or the channel.
 */
export async function sendImmediateNotification(s: AppState): Promise<boolean> {
  const p = await withTimeout(load(), 6000, null)
  if (!p) return false
  if (!(await requestNotificationPermission())) { lastError = 'permission not granted'; return false }
  const msg = pickReminder(s)
  try {
    await withTimeout(p.schedule({
      notifications: [{
        id: DAILY_ID + 2,
        title: msg.title,
        body: msg.body,
        channelId: 'synaptix-daily',
        smallIcon: 'ic_stat_synaptix',
        extra: { route: msg.route },
      }],
    }), 6000, undefined)
    return true
  } catch (e) {
    lastError = `immediate: ${e instanceof Error ? e.message : String(e)}`
    return false
  }
}

export async function notificationsAvailable(): Promise<boolean> {
  return (await withTimeout(load(), 6000, null)) !== null
}

/** Android 13+ requires the POST_NOTIFICATIONS runtime permission. */
export async function requestNotificationPermission(): Promise<boolean> {
  const p = await withTimeout(load(), 6000, null)
  if (!p) return false
  const current = await withTimeout(p.checkPermissions(), 4000, { display: 'prompt' })
  if (current.display === 'granted') return true
  // 30s: long enough for someone to read the system dialog, short enough
  // that a dismissed dialog cannot wedge the screen.
  const asked = await withTimeout(p.requestPermissions(), 30_000, { display: 'denied' })
  return asked.display === 'granted'
}

// ── Message selection ────────────────────────────────────────
export interface Reminder {
  title: string
  body: string
  /** Hash route opened when the notification is tapped. */
  route: string
}

const DAY = 86_400_000

/**
 * Picks the message from what the account has actually been doing.
 *
 * Generic daily nudges get dismissed on sight; one that knows you have
 * not trained in four days, or that you are eleven points off your best,
 * is worth opening. All of this is read from the local store - nothing is
 * sent anywhere to produce it.
 */
export function pickReminder(s: AppState): Reminder {
  const medical = s.identity?.experience === 'MEDICAL_TRAINEE'
  const now = Date.now()

  if (medical) {
    const sessions = [...(s.training.sessions ?? [])].sort(
      (a, b) => (b.completedAt ?? b.startedAt) - (a.completedAt ?? a.startedAt),
    )
    const last = sessions[0]
    const daysSince = last ? Math.floor((now - (last.completedAt ?? last.startedAt)) / DAY) : null
    const best = s.training.identity?.personalBest ?? 0
    const streak = s.training.identity?.streakDays ?? 0

    if (daysSince === null) {
      return {
        title: 'Start your first drill',
        body: 'Layered Resistance takes four minutes and sets your baseline.',
        route: '#/app/train',
      }
    }
    if (daysSince >= 3) {
      return {
        title: `${daysSince} days since your last session`,
        body: 'Steadiness decays faster than it builds. One drill is four minutes.',
        route: '#/app/train',
      }
    }
    if (streak >= 2) {
      return {
        title: `${streak} day streak`,
        body: 'One session keeps it alive.',
        route: '#/app/train',
      }
    }
    if (best > 0) {
      const current = s.training.identity?.edgeScore ?? 0
      const gap = Math.max(0, best - current)
      return {
        title: 'Beat your personal best',
        body: gap > 0 && gap < 40
          ? `You are ${gap} points off ${best}. Close it today.`
          : `Your best is ${best}. Tremor Hold is where most of the margin is.`,
        route: '#/app/train',
      }
    }
    return {
      title: 'Time to train',
      body: 'Pick a drill and keep the hand calibrated.',
      route: '#/app/train',
    }
  }

  // Patient experience.
  const flagged = (s.health.labs ?? []).reduce(
    (n, p) => n + p.analytes.filter(outOfRange).length, 0,
  )
  const breathing = s.health.breathing ?? []
  const lastCalm = breathing.length ? Math.max(...breathing.map((b) => b.recordedAt)) : 0
  const daysSinceCalm = lastCalm ? Math.floor((now - lastCalm) / DAY) : null

  if (flagged > 0) {
    return {
      title: 'Something on your mind?',
      body: `You have ${flagged} result${flagged > 1 ? 's' : ''} worth discussing. Worrying about them is normal - here is a way to settle first.`,
      route: '#/app/calm',
    }
  }
  if (daysSinceCalm === null) {
    return {
      title: 'Feeling anxious?',
      body: 'Two minutes of guided breathing can take the edge off.',
      route: '#/app/calm/breathe',
    }
  }
  if (daysSinceCalm >= 2) {
    return {
      title: 'A moment to check in',
      body: 'It has been a few days. How are you doing today?',
      route: '#/app/calm/check',
    }
  }
  return {
    title: 'Feeling anxious?',
    body: 'Your calm tools are a tap away.',
    route: '#/app/calm',
  }
}

// ── Scheduling ───────────────────────────────────────────────
/*
 * Daily at a fixed time means `on`, NOT `at` with repeats.
 *
 * The first version used { at: <next occurrence>, repeats: true,
 * every: 'day' }, which reads correctly and does not work. Reading the
 * plugin's LocalNotificationManager.java:
 *
 *   Date at = schedule.getAt();
 *   if (at != null) {
 *     if (schedule.isRepeating()) {
 *       long interval = at.getTime() - new Date().getTime();
 *       alarmManager.setRepeating(AlarmManager.RTC, at.getTime(), interval, pi);
 *     }
 *     ...
 *     return;                      // `every` is never reached
 *   }
 *
 * The repeat interval is the gap between NOW and the first fire, not a
 * day. Scheduling 19:00 at 18:00 would have repeated hourly, and the
 * "set it two minutes ahead to test" instruction would have produced a
 * notification every two minutes until it was cancelled.
 *
 * The `on` branch is the cron-style one: DateMatch computes the next
 * trigger, and TimedNotificationPublisher reschedules the following day
 * after each fire. That is a genuine daily reminder.
 */
export function nextOccurrence(hour: number, minute: number): Date {
  const at = new Date()
  at.setHours(hour, minute, 0, 0)
  if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1)
  return at
}

/**
 * Schedules (or reschedules) the single daily reminder.
 *
 * The message is chosen when the reminder is SCHEDULED, not when it
 * fires, because a local notification carries fixed text. It is therefore
 * rescheduled on every app open, so the content follows the user's
 * current state rather than whatever was true the day they enabled it.
 */
export async function scheduleDaily(prefs: NotifPrefs, s: AppState): Promise<boolean> {
  const p = await withTimeout(load(), 6000, null)
  if (!p) return false

  await withTimeout(p.cancel({ notifications: [{ id: DAILY_ID }] }), 4000, undefined)
  if (!prefs.enabled) return true

  const granted = await requestNotificationPermission()
  if (!granted) return false

  const msg = pickReminder(s)
  await withTimeout(p.schedule({
    notifications: [{
      id: DAILY_ID,
      title: msg.title,
      body: msg.body,
      channelId: 'synaptix-daily',
      smallIcon: 'ic_stat_synaptix',
      extra: { route: msg.route },
      schedule: {
        // Fires at this hour and minute every day; the hour/minute pair
        // with no date is what makes it recur.
        on: { hour: prefs.hour, minute: prefs.minute },
        // Without this the alarm is a plain set() on a device that has not
        // granted exact alarms, which Doze can hold until the screen comes
        // on. A once-a-day reminder is cheap enough to wake for.
        allowWhileIdle: true,
      },
    }],
  }), 6000, undefined)
  return true
}

export async function cancelDaily(): Promise<void> {
  const p = await withTimeout(load(), 6000, null)
  await p?.cancel({ notifications: [{ id: DAILY_ID }] }).catch(() => undefined)
}

/** Fires in ten seconds, so the setting can be proven rather than trusted. */
export async function sendTestNotification(s: AppState): Promise<boolean> {
  const p = await withTimeout(load(), 6000, null)
  if (!p) { lastError = 'plugin not available'; return false }
  if (!(await requestNotificationPermission())) { lastError = 'permission not granted'; return false }
  const msg = pickReminder(s)
  await withTimeout(p.schedule({
    notifications: [{
      id: DAILY_ID + 1,
      title: msg.title,
      body: msg.body,
      channelId: 'synaptix-daily',
      smallIcon: 'ic_stat_synaptix',
      extra: { route: msg.route },
      // One-shot, so `at` is correct here - there is no repeat to get wrong.
      schedule: { at: new Date(Date.now() + 10_000), allowWhileIdle: true },
    }],
  }), 6000, undefined)
  return true
}

/**
 * Routes a tapped notification.
 *
 * Assigning location.hash rather than calling the router's navigate:
 * the tap can arrive before React has mounted a router, and HashRouter
 * picks the change up either way. Routing happens after whatever sign-in
 * the app requires, because the route only resolves once the guards in
 * App.tsx allow it - a tap on a locked device lands on the login screen
 * and continues to the right tab afterwards.
 */
export async function initNotificationRouting(): Promise<void> {
  const p = await withTimeout(load(), 6000, null)
  if (!p) return
  await p.addListener('localNotificationActionPerformed', (event) => {
    const route = event?.notification?.extra?.route
    if (typeof route === 'string' && route.startsWith('#/')) {
      window.location.hash = route.slice(1)
    }
  })
}
