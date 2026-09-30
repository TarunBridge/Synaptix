# Handing Synaptix to testers

Written for a round of six testers on their own phones, each with their own
account, exercising sign-up, email OTP, authenticator MFA, password recovery
and the review desk.

## 1. Make email reach addresses other than mine

This is the blocker, and everything else depends on it. SMTP was Resend on
the shared `onboarding@resend.dev` sender, which **only delivers to the
Resend account owner**. Since in-app sign-up gates on an emailed six-digit
code, a tester on that configuration cannot get past the first screen.

Gmail will relay with an app password and delivers to anyone.

1. Google Account -> Security -> enable **2-Step Verification** (app
   passwords do not exist without it).
2. Still under Security -> **App passwords** -> create one named "Synaptix".
   Google shows a 16 character string once. Copy it.
3. Supabase -> Project Settings -> Authentication -> **SMTP Settings** ->
   Enable custom SMTP:

   | Field | Value |
   |---|---|
   | Host | `smtp.gmail.com` |
   | Port | `465` |
   | Username | my Gmail address |
   | Password | the 16 character app password, not my Google password |
   | Sender email | the same Gmail address |
   | Sender name | `Synaptix` |

4. Supabase -> Authentication -> **Rate Limits**. The default is 30 emails
   per hour, which six testers signing up and retrying will exhaust. Raise
   it to 100.

Gmail allows roughly 500 messages a day, far beyond a test round. For
submission, a verified domain in Resend is the cleaner answer, because mail
then comes from the project rather than from my personal address.

## 2. Check the email templates are codes, not links

Authentication -> Emails. All three must use `{{ .Token }}`:

- **Confirm signup**
- **Magic Link**
- **Reset Password**

A `{{ .ConfirmationURL }}` link points at the Site URL, which for an
installed APK loading from `https://localhost` goes nowhere. See
`docs/PASSWORD-RECOVERY.md`.

## 3. Build the APK to hand out

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
cd C:\Users\Tarun\Desktop\Synaptix\synaptix
npm run sync:web
cd android
.\gradlew.bat assembleDebug
```

The file is `android\app\build\outputs\apk\debug\app-debug.apk`.

A debug APK is correct for this. It is already signed with the debug
keystore, so it installs without Play, and `FLAG_SECURE` is gated on the
debuggable flag, which means testers can take screenshots to report bugs.
Its application id carries the `.debug` suffix, so it installs alongside any
other build rather than replacing it.

Share it by Google Drive link or WhatsApp. On first install Android warns
about an unknown source; the tester allows installation for whichever app
delivered the file. Some devices additionally warn that the app was scanned
and is unrecognised - continue anyway.

## 4. What each tester does

1. Install and open. Native teal splash, then the Synaptix splash.
2. Sign up with **their own email**, choosing their own role. A six-digit
   code arrives; it can land in spam the first time.
3. Set a password of at least twelve characters.
4. Enrol an authenticator: Google Authenticator, Microsoft Authenticator,
   Authy or 1Password all work, since it is standard TOTP. Scan the QR,
   enter the six digits.
5. From then on every sign-in requires the code, and the sensitive-operation
   step-up asks for one as well.

## 5. Optional, per tester, from the SQL editor

Promote someone to the trainee experience without going through onboarding:

```sql
update identity.profiles
set role = 'DOCTOR'::identity.role, experience = 'MEDICAL_TRAINEE'
where user_id = (select id from auth.users where email = 'them@example.com');
```

Let someone test the review desk at `#/admin`:

```sql
insert into identity.admins (user_id)
select id from auth.users where email = 'them@example.com'
on conflict do nothing;
```

Give someone a verified professional state without a review:

```sql
update identity.assurance
set verification_status = 'VERIFIED', verified_at = now()
where user_id = (select id from auth.users where email = 'them@example.com');
```

Leave at least two testers unverified, so the review desk has real
applications to approve and `decide_review()` refusing self-review can be
demonstrated rather than described.

## 6. What to ask them to report

- The launch sequence and the launcher icon.
- Sign-up: did the code arrive, how long did it take, spam or inbox.
- Authenticator enrolment and a later sign-in.
- Password recovery end to end, including the authenticator step.
- The three training exercises at Expert, and whether the difficulty is
  fair. Ask them to try resting the phone on a table: the run should be
  flagged and score zero.
- Accessibility: typeface, text size, bold, tap targets, line spacing.
- Anything that looks wrong at their text size, since that is where the
  sheet positioning bug hid.

## 7. Free tier limits, for six users

Nothing here comes close: Supabase free allows 50,000 monthly active users
and 500MB of database. Storage for credential uploads is 1GB, and a scanned
certificate is a few hundred KB.
