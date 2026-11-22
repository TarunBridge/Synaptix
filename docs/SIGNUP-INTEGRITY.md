# Signup integrity: why a provisional row exists, and what we do about it

## The behaviour you saw

Sign up, reach the code screen, back out, start again with the same address, and the app
says *"You already have an account"* — for an account that was never created. In the
Supabase user list the address is there, with **Last sign in: Waiting for verification**.

## The cause, stated plainly

Supabase Auth creates the `auth.users` row **when the code is requested**, not when it is
verified. `signInWithOtp({ shouldCreateUser: true })` inserts the user, issues the code,
and only sets `email_confirmed_at` when the code comes back. That is the provider's
design, and no client change can prevent the insert.

So an abandoned signup leaves a real row: no password, no confirmation, no finished
onboarding. It is not an account, but nothing in the schema said so.

## What we changed

**1. An account only counts once onboarding finishes.** `identity.profiles` carries
`onboarding_completed`, written only when the signup flow completes (migration 0013).
Until then the row is *provisional*.

**2. A provisional row is removed when the person comes back** (migration 0014).
`identity.reclaim_signup(email)` returns one of three answers:

| Answer | Meaning | What the app does |
| --- | --- | --- |
| `exists` | a **finished** account holds this address | shows the sign-in screen |
| `deleted` | a provisional row was found and removed | carries on with signup |
| `none` | nothing there | carries on with signup |

**3. Anything nobody came back for is purged by age.**
`identity.purge_abandoned_signups(24)` deletes provisional rows older than the window.
The migration runs it once for rows older than an hour, so today's ghosts are gone before
the demo.

**4. The client no longer asks Supabase directly.** The previous check
(`signInWithOtp({ shouldCreateUser: false })`) was wrong twice over: it **sent a code**
every time it ran, and it could not tell a provisional row from a real account. The app
now calls the `signup-state` edge function, which is the only place with the privileges to
look at `onboarding_completed`, and which uses the service role key Supabase injects into
every function — so that key still never reaches the client.

## Why this is not the last word

The provisional row still exists for the minutes between requesting a code and verifying
it. That window cannot be closed while Supabase issues the code.

Removing it entirely means owning the code issuance:

1. `identity.pending_signups` — email, hashed code, expiry, attempts, no auth user.
2. An edge function issues the code and emails it through our own provider.
3. The code is verified against that table, not against Supabase Auth.
4. Only when onboarding finishes does an edge function call the Admin API to create the
   user with the chosen password.

That is roughly a day's work, and it trades Supabase's rate limiting, delivery
infrastructure and brute-force protection for our own. It is the correct end state for a
production launch; for this phase, the reclaim-and-purge rule gives the same visible
behaviour — no lingering accounts, no false "already registered" — without taking on
email delivery. Both are recorded here rather than left as an unstated assumption.

## What to run

```sql
-- migration 0014, in the SQL Editor
-- supabase/migrations/0014_pending_signups.sql
```

```powershell
supabase functions deploy signup-state --no-verify-jwt
```

Then rebuild the app, because the client half of the fix is the call to that function.

## How to verify

```sql
-- provisional rows left behind
select * from identity.signup_states where state <> 'account';
```

```sql
-- clear anything stale
select identity.purge_abandoned_signups(1);
```

Then, in the app: start a signup, reach the code screen, back out, start again with the
**same** address. It must proceed to a code rather than to "you already have an account".
Finish the signup, and the same address must then be refused — correctly, this time,
because it is now a real account.

## The tests that prove it

| Test | Pass condition |
| --- | --- |
| Abandon at the code screen, restart with the same address | a code is sent; no "already registered" screen |
| Finish signup, then try to sign up again with the same address | the sign-in screen appears |
| `select * from identity.signup_states` after abandoning | the row reads *provisional*, not *account* |
| `select identity.purge_abandoned_signups(0)` | returns the number of provisional rows removed |
| An unfinished account tries to read data | zero rows, because migration 0013 gates every health and training policy on `app.onboarded()` |
