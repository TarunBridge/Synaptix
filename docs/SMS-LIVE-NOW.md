# Connecting BulkSMS to the app, now that a test text already works

Your credential is proven. What is left is four commands and two clicks, because
the code that sends the text is not in the app - it is a Supabase function.

**Total time: about 15 minutes. No credit top-up needed for your volume.**

---

## Why it is not "paste a key into the app"

An OTP has two halves. Supabase generates the six digits, enforces the five-minute
expiry, counts the attempts and rate-limits per hour. Something then has to hand
that code to BulkSMS. That something is an Edge Function, and it holds the
credential so the app never does.

```
app  ->  Supabase Auth (makes the code)  ->  Send SMS hook
                                                 |
                                                 v
                                     supabase/functions/send-sms
                                                 |
                                                 v
                                          BulkSMS API  ->  phone
```

So: deploy the function, give it the credential, then point the hook at it.

---

## Step 1 - Get your credential in the form the function expects

You already sent a test SMS, so you have one of two things. Check which:

**A. A token (id + secret)** - BulkSMS dashboard -> **Settings -> API Tokens**.
You see a *Token ID* and, when created, a *Token Secret*.

```powershell
supabase secrets set BULKSMS_TOKEN_ID=your_id BULKSMS_TOKEN_SECRET=your_secret
```

**B. A site token (one long string)** - older accounts. Dashboard -> **Settings ->
API** or **Developer -> API**, a single token.

```powershell
supabase secrets set BULKSMS_SITE_TOKEN=your_long_token
```

The function accepts either; it checks for the site token first. You do not need
both.

---

## Step 2 - Install the CLI and link the project

```powershell
npm install -g supabase
supabase login
cd C:\Users\Tarun\Desktop\Synaptix\synaptix
supabase link --project-ref qljglzlnlbypjeagtukr
```

`supabase link` asks for the database password once - the same one you use for the
SQL Editor. If you do not have it: Supabase -> Project Settings -> Database ->
Reset database password.

---

## Step 3 - Make up the webhook secret and set it

This one is yours, not BulkSMS's. Any long random string:

```powershell
$hook = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | % {[char]$_})
supabase secrets set SEND_SMS_HOOK_SECRET=v1,whsec_$hook
$hook = "v1,whsec_$hook"
Write-Host "Paste this into the Supabase hook form later: $hook"
```

Keep that window open - you paste the same string into the dashboard in step 6.

---

## Step 4 - Deploy the function

```powershell
supabase functions deploy send-sms --no-verify-jwt
```

`--no-verify-jwt` is required, not a weakening: the hook fires before any JWT
exists, so the request is authenticated by the signature instead, which the
function verifies on every call.

It prints a URL:

```
https://qljglzlnlbypjeagtukr.supabase.co/functions/v1/send-sms
```

---

## Step 5 - Prove it with a real text, before touching anything else

This is the step that saves the evening. One call, one text, no signup:

```powershell
Invoke-RestMethod -Method Post `
  -Uri "https://qljglzlnlbypjeagtukr.supabase.co/functions/v1/send-sms?selftest=1" `
  -Headers @{ Authorization = "Bearer $hook" } `
  -ContentType "application/json" `
  -Body '{"test":"+27821234567"}'
```

| What comes back | Meaning |
| --- | --- |
| `status 200` and your phone buzzes | done, go to step 6 |
| `401 unauthorised` | `$hook` in this window does not match the secret you set |
| `"No BulkSMS credentials..."` | step 1 did not apply - run `supabase secrets list` |
| `status 401` inside `bulkSms` | the BulkSMS credential itself is wrong; re-copy it |
| `status 400` | the number format - it must be `+27...`, no spaces |

---

## Step 6 - Point Supabase at the function (two clicks, both needed)

1. **Authentication -> Providers -> Phone**: turn **Phone** on. This is what lets
   Supabase generate the code at all; the hook only delivers it. Leave the provider
   fields inside this screen empty - the hook overrides them.
2. **Authentication -> Hooks -> Send SMS**: choose **HTTPS**, paste the function
   URL from step 4, and paste the `v1,whsec_...` string from step 3 into the secret
   field. Save.
3. While you are there: set **OTP expiry** to `300`.

---

## Step 7 - Test in the app

Sign up as **Healthcare professional** - that path has a phone step. Enter your
own number as `082 123 4567`; the app converts it to `+27821234567` before sending.

You should get a text within seconds and the six digits should be accepted.

To use SMS as a second factor instead: signup -> **Add a second factor** ->
**SMS code**, which is now selectable.

---

## On not topping up

You do not need to. **A successful test SMS means the account already has enough
credit for a handful of messages** - BulkSMS blocks sending at zero, so what you
saw proves the balance is non-zero.

At roughly R0.25 to R0.35 a message, five OTPs is under R2. What will bite is
*repeated testing*: every failed attempt that triggers a resend is another text.
So:

- test with a plan, not by tapping resend repeatedly
- Supabase rate-limits OTP requests per hour, which protects your balance as much
  as it protects the app
- after the demo, set the hook to disabled if you will not be using it for a while

---

## If it does not work, in the order to check

```powershell
supabase secrets list          # are the names there? (values are hidden, that is normal)
supabase functions logs send-sms   # what did the last call actually do?
```

The log names the destination number and BulkSMS's own reply, and never the code
itself.

| Symptom in the app | Real cause |
| --- | --- |
| "Text messages are not switched on for this project yet" | the function answered, but BulkSMS refused - check `functions logs` |
| The code never arrives and the app says nothing | the hook URL is wrong, or Phone provider is off |
| "That code has expired" immediately | OTP expiry left at the default and the phone clock is off |
| Works in the self-test, fails in the app | the hook secret in the dashboard does not match step 3 |

---

## What to say if the panel asks

> "Code generation and rate limiting stay inside Supabase. Delivery goes out
> through a South African gateway behind a signed webhook, so the credential never
> reaches the phone, and a text costs about a quarter of what an international
> provider charges. The sender shows as a gateway number rather than our name,
> because South African networks do not carry alphanumeric sender IDs - so the app
> names itself in the first line of the message instead, which is the standard
> approach here."
