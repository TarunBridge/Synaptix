# Reminders

Added in v2.11.0.

## Local, not push

These are **local notifications**: the device schedules and fires them
itself through `@capacitor/local-notifications`. No Firebase project, no
`google-services.json`, no server, no device-token table, no cost, and they
work with no connection.

Everything the app currently has to say is a reminder on a timer, and a
timer is what a local notification is. Push would only be needed for
messages the SERVER originates, which this app has exactly two candidates
for:

- "Your professional verification was approved" - decided by a reviewer, on
  another device, at an unpredictable time.
- "A new application reached the review desk" - for reviewers.

Both are listed under open items rather than half-built. The seam is small:
a `device_tokens` table, an Edge Function that calls FCM, and the
`@capacitor/push-notifications` plugin. The routing, the channel, the icon
and the settings screen built here would all be reused.

## What it sends

One reminder a day, at a time the user picks. The text is chosen from the
account's actual state by `pickReminder()` in `src/lib/notifications.ts`,
because a generic daily nudge gets dismissed on sight.

Medical trainee:

| Condition | Message | Opens |
|---|---|---|
| No sessions ever | "Start your first drill" | `/app/train` |
| 3+ days since the last session | "N days since your last session" | `/app/train` |
| Streak of 2 or more | "N day streak - one session keeps it alive" | `/app/train` |
| Within 40 points of the personal best | "You are N points off X. Close it today." | `/app/train` |
| Otherwise | "Time to train" | `/app/train` |

Patient:

| Condition | Message | Opens |
|---|---|---|
| Flagged lab results | "Something on your mind?" with the count | `/app/calm` |
| No breathing records | "Feeling anxious?" | `/app/calm/breathe` |
| 2+ days since the last calm session | "A moment to check in" | `/app/calm/check` |
| Otherwise | "Feeling anxious?" | `/app/calm` |

Nothing clinical is asserted and no result value appears in a notification,
which would otherwise be health data on a lock screen.

## Daily means `on`, not `at` with repeats

The obvious schedule - `{ at: nextOccurrence, repeats: true, every: 'day' }` -
is wrong, and wrong in a way that looks right. From the plugin's
`LocalNotificationManager.java`:

```java
Date at = schedule.getAt();
if (at != null) {
  if (schedule.isRepeating()) {
    long interval = at.getTime() - new Date().getTime();
    alarmManager.setRepeating(AlarmManager.RTC, at.getTime(), interval, pi);
  }
  ...
  return;            // `every` is never reached
}
```

The repeat interval is the gap between **now** and the first fire, not a
day. Scheduling 19:00 while it is 18:00 repeats hourly; testing it by
setting a time two minutes ahead would fire every two minutes forever.

`{ on: { hour, minute } }` is the cron-style branch: `DateMatch` computes the
next trigger and `TimedNotificationPublisher` reschedules the following day
after each fire. `allowWhileIdle: true` is set alongside it, because without
exact-alarm permission the alarm is otherwise a plain `set()` that Doze can
hold until the screen comes on.

## Why it reschedules on every launch

A local notification carries fixed text, decided when it is scheduled. If it
were scheduled once, the message would be frozen at whatever was true that
day - "3 days since your last session" would still be saying three a
fortnight later. `App.tsx` therefore reschedules on every launch, so the
message tracks the current state. The id is fixed (1001), so rescheduling
replaces rather than stacks.

## Tapping it

`initNotificationRouting()` listens for `localNotificationActionPerformed`
and assigns `window.location.hash`, rather than calling the router's
navigate. The tap can arrive before React has mounted a router, and
HashRouter picks the change up either way. Because it is a route and not a
bypass, the app's own guards still apply: a tap on a locked phone lands on
the login screen and continues to the right tab after sign-in.

## Android specifics

- **Channel.** Android 8+ discards any notification without a channel, and
  the schedule call still succeeds - so it fails silently. The channel
  `synaptix-daily` is created when the plugin loads.
- **POST_NOTIFICATIONS.** A runtime permission from Android 13. Asked for
  the first time reminders are switched on; a refusal turns the setting back
  off and says so, rather than leaving a switch on that does nothing.
- **SCHEDULE_EXACT_ALARM is deliberately not requested.** A daily nudge does
  not need to defeat Doze, and Play scrutinises that permission. The
  reminder can drift by a few minutes, which is correct for what it is.
- **Status-bar icon.** `ic_stat_synaptix`, a white-on-transparent
  silhouette at five densities. Android tints the small icon, so a
  full-colour bitmap renders as a white blob.

## Settings

`#/app/profile/reminders` - one switch, one time picker, a live preview of
what today's message would say, and a test that fires in ten seconds.

A per-type matrix was considered - training, scores, check-ins,
verification, each with its own switch - and rejected. Four controls
governing one message a day is a settings screen pretending to be a feature,
and each switch is another state to test. The message adapts instead.

## The plugin is read off the bridge, not imported

`await import('@capacitor/local-notifications')` looks harmless and is the
pattern the rest of `platform.ts` uses. Inside a Capacitor WebView it is a
lazy chunk fetched over `https://localhost`, and when that request stalls the
promise never settles.

Because `load()` is awaited by every function in `lib/notifications.ts`, one
stalled fetch wedged the entire feature: the diagnostics card sat on
"Checking..." forever, every button sat on "Working...", and Cancel all
reminders did nothing - all of which were reported together, from that single
line.

On a native build the plugin is already registered at
`window.Capacitor.Plugins.LocalNotifications`, so it is read directly from
there: nothing to fetch, nothing to await. The dynamic import remains only as
the development-browser fallback, raced against a five second timeout.

Two related repairs went in alongside it:

- `load()` only latches its `loaded` flag on SUCCESS. It used to latch
  before the attempt, so one failure poisoned the flag and every later call
  returned null without retrying, for the rest of the session.
- The diagnostics card reads the bridge SYNCHRONOUSLY - Capacitor present,
  platform, whether the plugin is registered, and the full list of
  registered plugins. The card's job is to describe a plugin that is not
  answering, so it must not depend on that plugin answering.

## Native calls are always guarded by a timeout

Capacitor bridges a JS promise to an Android callback. If that callback is
never delivered - the permission dialog dismissed by tapping outside it, the
activity recreated mid-call, the plugin failing quietly - the promise never
settles. Any UI that set a busy flag before awaiting it then stays disabled
until the screen is remounted.

That is what made the Reminders screen feel unreliable in v2.11.0: the time
picker would not open and "Send a test now" sat greyed out, but going back
and returning fixed it, because the component remounted with a fresh flag.

Every plugin call now goes through `withTimeout()` with a sensible ceiling
(4s for checks and cancels, 6s for scheduling, 30s for the permission dialog
since a person has to read it), and every handler clears its busy flag in a
`finally`. The timeouts stop the hang; the `finally` stops it mattering if
one ever gets through.

## Testing it on a device

1. Reminders on, set the time two minutes ahead, leave the app.
2. Or use **Send a test now** and background the app within ten seconds -
   Android suppresses notifications for the app that is in the foreground.
3. Lock the phone and tap the notification: it should open the training or
   calm tab, after sign-in if the session needs it.
