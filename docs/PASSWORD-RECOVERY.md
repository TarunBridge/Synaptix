# Password recovery

Added in v2.10.12, after the emailed reset link landed on `localhost` and did
nothing.

## Why the link could never work

`resetPasswordForEmail()` sends whatever the Supabase "Reset Password"
template contains, and the default template is a `{{ .ConfirmationURL }}`
link pointing at the project's Site URL.

Synaptix has no Site URL. It is an installed APK whose WebView loads the
bundle from `https://localhost`, so a tapped link opens a browser on
`localhost` and dies there. Making a link work would need:

1. a registered domain, and
2. an Android App Link intent filter with a `.well-known/assetlinks.json`
   hosted on that domain, and
3. a handler that pulls the token out of the URL and feeds it to the app.

That is the same domain requirement that put passkeys out of scope. Since
sign-in already uses emailed six-digit codes, recovery uses one too.

## The flow

1. Recovery screen collects the email and calls `resetPasswordForEmail()`.
2. The email carries a six-digit code, because the template is `{{ .Token }}`.
3. `verifyOtp({ type: 'recovery' })` exchanges the code for a session.
4. If the account has a verified authenticator, the session is AAL1 and
   Supabase refuses `updateUser({ password })`, so a TOTP code is required
   first and `challengeAndVerify` raises the session to AAL2.
5. `updateUser({ password })` sets the password, every other session is
   revoked, and the recovery session is signed out so the new password has to
   be used.

## What can and cannot recover an account

There are three routes, and only three. This is worth stating plainly because
the Security screen used to advertise a fourth that did nothing.

| Situation | Route | Where it happens |
| --- | --- | --- |
| Forgot the password | Emailed six-digit code, then a new password | Login -> recovery link -> `/recover` |
| ...and an authenticator is enrolled | The same, plus a TOTP code, because a recovery session is AAL1 | `/recover`, step 3 |
| Lost the authenticator | An administrator removes the factor, or the dashboard does | No self-service, by design |

### The recovery codes that used to be here

Security -> Recovery showed eight codes, "each one works once". They were
generated on the device at every sign-in, never stored, never sent to the
server and never checked by anything - there is no recovery-code table in any
migration. They have been removed rather than implemented, because a recovery
code that no screen and no function reads is worse than no feature at all: it
promises a way back into the account that does not exist.

If they are ever wanted properly they need a table of hashes, a function that
consumes one exactly once, issuance when a factor is enrolled rather than on
every launch, and a screen that lets either a six-digit email code or a
`XXXXX-XXXXX` code through. That is a feature with a migration and a test plan,
not a label.

## Supabase configuration, done once

Authentication -> Emails -> **Reset Password** template. Replace the default
body with a code:

```html
<h2>Reset your Synaptix password</h2>
<p>Enter this code in the app:</p>
<p style="font-size:28px;letter-spacing:6px;font-weight:700">{{ .Token }}</p>
<p>The code lasts one hour. If you did not ask for it, ignore this email.</p>
```

The **Confirm signup** and **Magic Link** templates were already switched to
`{{ .Token }}` in v2.0.1 for the same reason. Reset Password was missed
because nothing in the app called it yet.

## The delivery limit, which matters for handing the app to other people

SMTP is Resend on the shared `onboarding@resend.dev` sender, and that sender
**only delivers to the Resend account owner's address**. Anyone else gets
nothing. Recovery therefore works for me and for no one else until one of
these is done:

| Option | Cost | Effect |
|---|---|---|
| Verify a domain in Resend | about R150/yr for the domain | Email reaches anybody. The real fix. |
| Turn off **Confirm email** in Authentication -> Providers -> Email | free | Testers register with any address and a password, no email needed. Recovery still will not reach them. |
| Create their accounts myself in Authentication -> Users, with **Auto Confirm** | free | I hand out the passwords. No email involved at any point. |

For a round of colleague testing, the second and third options are enough.
The first is the one to do before submission if the marker is expected to
register an account themselves.
