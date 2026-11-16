# SMS verification: what to switch on, in order

The app side is done. `sendPhoneOtp()` and `verifyPhoneOtp()` exist, the signup
phone step now calls them, and SMS is selectable as a second factor. What is left
is entirely in the Supabase project, because texts cost money and someone has to
own the sending account.

Two routes. Pick one.

| | Route A: a provider Supabase already supports | Route B: a South African provider through the Send SMS hook |
| --- | --- | --- |
| Setup | About 10 minutes, all in the dashboard | About 45 minutes, one function deploy |
| Cost to a SA number | roughly R0.85 per message | roughly R0.20 to R0.35 |
| Code changes | none | none, the hook is already written |
| Use it when | you want SMS working today | you are sending at volume, or need a local sender ID |

---

## Route A: the quick one (Twilio, Vonage, MessageBird, Textlocal)

1. Create the provider account and buy a number that can send to South Africa.
2. Supabase dashboard -> **Authentication -> Providers -> Phone**.
3. Turn Phone on. Paste the provider credentials.
4. Set **SMS OTP expiry** to 300 seconds (five minutes is plenty for a text).
5. Save, then in the app: sign up as a professional, reach the phone step, and
   send yourself a code.

That is it. The app needs no rebuild, because it asks Supabase rather than a
provider directly.

**Test it on a real number.** Some providers silently refuse +27 short codes.

---

## Route B: cheaper, uses the function already in this repo

The code is at `supabase/functions/send-sms/index.ts`. It normalises numbers to
E.164 (so `082 123 4567` becomes `+27821234567`) and signs the request with the
Standard Webhooks signature, which is what makes it safe to deploy without JWT
verification.

1. **Pick a local provider.** BulkSMS or Clickatell both work with South African
   numbers. You need an API token id and secret.
2. **Create the hook secret.**
   ```bash
   supabase secrets set SEND_SMS_HOOK_SECRET='v1,whsec_your_secret_here' \
                        BULKSMS_TOKEN_ID=xxx BULKSMS_TOKEN_SECRET=yyy
   ```
3. **Deploy the function.**
   ```bash
   supabase functions deploy send-sms --no-verify-jwt
   ```
   `--no-verify-jwt` is required and is not a weakening: the hook fires before a
   JWT exists, so the request is authenticated by the signature instead.
4. **Point Supabase at it.** Dashboard -> **Authentication -> Hooks -> Send SMS**
   -> HTTPS -> `https://<project-ref>.supabase.co/functions/v1/send-sms`.
5. **Paste the same secret** into the hook's form so the two match.
6. Sign up again and send yourself a code.

**If it fails**, check in this order: the secret in step 5 matches step 2 exactly;
the function logs in Supabase -> Edge Functions -> send-sms; and the provider
account has credit.

---

## Turning it on as a second factor, not just a phone check

Once a provider works:

1. Signup -> **Add a second factor** -> **SMS code** is now selectable.
2. The user enters a number, gets a text, and the factor is attached to the
   account.
3. Nothing else changes: the step-up gate already prefers an authenticator if one
   exists and falls back to a password otherwise. Add SMS to that order only if
   you want it offered as a step-up method - say so and it is a five-line change
   in `Profile.tsx`.

---

## What to say in the presentation

> "Phone verification is built and wired to Supabase. What is not switched on is
> a sending account, because texts cost money per message and that is a commercial
> decision rather than a technical one. The moment a provider is configured, the
> same screen sends a real code - there is no code change left to do."

That is honest, and it is the correct answer to "why is this not live".

---

## Costs, so nobody is surprised

At roughly 200 signups a month with one text each, Route A is about R170 a month
and Route B about R60. Two-factor use doubles it. Neither is free, which is why
this is a decision and not a task.
