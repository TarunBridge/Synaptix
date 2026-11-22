# BulkSMS to working SMS codes: the order to do it in

You have the BulkSMS account. Five steps remain, about twenty minutes. Do them in
this order - each one unblocks the next, and skipping one produces a failure that
looks like something else.

---

## 1. Prove BulkSMS works before you touch Supabase

Do this first. If it fails here, no amount of Supabase configuration will help,
and you will have saved yourself an hour of confusion.

### Get the API credentials

BulkSMS dashboard -> **Settings -> API Tokens -> Create token**.

You get two values:

| Field | What it is | Where it goes |
| --- | --- | --- |
| **Token ID** | the username half | `BULKSMS_TOKEN_ID` |
| **Token Secret** | the password half | `BULKSMS_TOKEN_SECRET` |

Leave the token unrestricted for now. You can restrict it to a single IP later
once the function is in a fixed region.

### Send yourself one message

Fastest proof, in PowerShell:

```powershell
$id     = "PASTE_TOKEN_ID"
$secret = "PASTE_TOKEN_SECRET"
$pair   = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("${id}:${secret}"))

Invoke-RestMethod -Method Post -Uri "https://api.bulksms.com/v1/messages" `
  -Headers @{ Authorization = "Basic $pair" } `
  -ContentType "application/json" `
  -Body '{"to":"+27821234567","body":"Synaptix test","encoding":"TEXT"}'
```

Replace the number with your own, in full international form with no spaces.

**What you should see:** your phone buzzes within a few seconds, and the response
contains a message id.

**If it fails:**

| Error | Cause | Fix |
| --- | --- | --- |
| `401 Unauthorized` | token id or secret wrong, or the pair was not base64'd | re-copy both, no spaces |
| `400 from not allowed` | a `from` was sent that the account cannot use | unset `BULKSMS_SENDER` - see step 2, SA has no alphanumeric sender |
| `400 invalid destination` | number not in E.164 | it must look like `+27821234567` |
| credit message | account has no credit | top up, even R50 is plenty for testing |

**Do not send this through Telegram, WhatsApp or a screenshot.** The token is a
password. If it ends up in a group chat, revoke it and make a new one.

---

## 2. Skip the sender ID - it does not exist for South Africa

There is no **Sender IDs** tab in BulkSMS, and that is not a plan limitation. Two
separate things are true:

**The control is not where I first said.** It sits under **User Account ->
Change Sender ID** (or Account -> Profile -> the "sender" field) and it only
unlocks **after SMS credits have been purchased**. A brand-new account with no
credit does not show it at all, which is why the settings menu looks empty.

**More importantly, alphanumeric sender IDs are not available in South Africa.**
The mobile networks block them, and BulkSMS says so in its own documentation:

> Sender ID is not available in South Africa or the United States of America due
> to the policy of the mobile network providers.

So a message to a South African number always arrives from a BulkSMS long number,
not from `Synaptix`. Nothing you configure changes that.

**What this means for the build**

* Leave `BULKSMS_SENDER` unset. The function only sends a `from` field when that
  variable exists, so unset is the correct state here anyway.
* Compensate in the message body, which the function already does:

  > 123456 is your Synaptix verification code. It expires in 5 minutes. Never share it.

  The app name is in the first line of the text, which is exactly what BulkSMS
  recommends for markets without sender IDs.
* Do not spend time on this. It is a network policy, not a task.

**The one thing you do need:** buy a small amount of credit before step 5 or
nothing sends. R50 to R100 is enough for a demo week at roughly R0.25 a message.
Credit also unlocks the Change Sender ID control, if you ever send to a country
that supports it.

## 3. Install the Supabase CLI and log in

On Windows, in PowerShell:

```powershell
npm install -g supabase
supabase login
supabase link --project-ref qljglzlnlbypjeagtukr
```

`supabase link` asks for the database password once. It is the same password you
use for the SQL Editor. If you do not have it, reset it in
Supabase -> Project Settings -> Database.

You should now have a `supabase/` folder in the project with your function in it.

---

## 4. Set the three secrets

```powershell
supabase secrets set BULKSMS_TOKEN_ID=your_token_id `
                     BULKSMS_TOKEN_SECRET=your_token_secret `
                     SEND_SMS_HOOK_SECRET=v1,whsec_pick_a_long_random_string
```

Do not set `BULKSMS_SENDER` - South African networks do not carry alphanumeric
sender IDs, so the field would be rejected. See step 2.

Notes that matter:

* **No spaces around the `=`**, no quotes around the values.
* `SEND_SMS_HOOK_SECRET` is a password you invent, not one from BulkSMS. Make it
  long and random - 40 characters is plenty. You will paste the same string into
  Supabase's hook form in step 7, and the two must match exactly.
* The `v1,whsec_` prefix is conventional but the function strips it before
  verifying, so any long random string works.

To check what is set:

```powershell
supabase secrets list
```

It shows names and a hash, never the values. That is normal.

---

## 5. Deploy the function

```powershell
supabase functions deploy send-sms --no-verify-jwt
```

`--no-verify-jwt` is required and is not a weakening: the hook fires before any
JWT exists, so the request is authenticated by the webhook signature instead -
which the function verifies on every call.

The deploy prints the URL. It looks like:

```
https://qljglzlnlbypjeagtukr.supabase.co/functions/v1/send-sms
```

---

## 6. Prove the deployed function sends, without a signup

This is the step that saves the evening. One call, one real text:

```powershell
$hook = "v1,whsec_pick_a_long_random_string"   # the same string as step 4

Invoke-RestMethod -Method Post `
  -Uri "https://qljglzlnlbypjeagtukr.supabase.co/functions/v1/send-sms?selftest=1" `
  -Headers @{ Authorization = "Bearer $hook" } `
  -ContentType "application/json" `
  -Body '{"test":"+27821234567"}'
```

You should get JSON back with `"status": 200` and a BulkSMS message body, and a
text on your phone.

| Result | Meaning |
| --- | --- |
| `status: 200`, phone buzzes | everything from this point is configuration |
| `status: 401` | the `Authorization` header does not match `SEND_SMS_HOOK_SECRET` |
| `status: 400 from not allowed` | `BULKSMS_SENDER` is set - unset it, SA does not support it |
| `status: 401` from BulkSMS inside the JSON | token id/secret wrong in Supabase secrets |
| `{"error":"BULKSMS_TOKEN_ID / BULKSMS_TOKEN_SECRET are not set"}` | step 4 did not apply to this function |

If you see a 401, check the secret was set on the right project - `supabase
secrets list` after `supabase link` shows the linked project's secrets only.

---

## 7. Point Supabase's hook at the function

Two things on this screen, and both are needed.

1. Supabase dashboard -> **Authentication -> Providers -> Phone**: turn **Phone**
   on. Supabase still generates the code and enforces the rate limits; the hook
   only carries the delivery.
2. Supabase dashboard -> **Authentication -> Hooks -> Send SMS**: choose
   **HTTPS**, paste the function URL from step 5, and paste the same
   `SEND_SMS_HOOK_SECRET` string into the secret field.

Save. The hook screen shows a **Send test SMS** button on some plans - if it is
there, use it.

One more setting while you are in Authentication -> Providers -> Phone: set the
**OTP expiry** to `300` seconds.

---

## 8. Test it in the app

1. Open the app, start a professional signup, and choose **Healthcare
   professional** - that path includes the phone step.
2. Enter your own mobile number, `082 123 4567`.
3. The app normalises it to `+27821234567` before sending.
4. You should get a text within seconds, enter the six digits, and continue.

**If the app says "Text messages are not switched on for this project yet"**, the
function is responding but BulkSMS refused. Check the function logs:

```powershell
supabase functions logs send-sms
```

The log line names the destination and BulkSMS's own message, and never the code
itself.

**If the app says "Too many emails sent recently"** - that is the email path, not
SMS. Different step, different problem.

---

## 9. What "done" looks like

- [ ] A text arrives, and its first line names Synaptix (the sender shows as a
      BulkSMS number - that is normal and unavoidable in South Africa)
- [ ] The six digits are accepted by the app
- [ ] The code arrives again when you tap resend
- [ ] Supabase -> Authentication -> Users shows your number with a confirmed tick
- [ ] `supabase functions logs send-sms` shows a 200, not a 4xx

---

## Turning SMS on as a second factor

Once the above works, signup -> **Add a second factor** -> **SMS code** is
selectable, and the code is real. Nothing else needs to change: the step-up gate
already prefers an authenticator when one exists and falls back to a password
otherwise.

---

## Costs and limits to know

* About R0.20 to R0.35 a text to a South African number on BulkSMS, against about
  R0.85 through Twilio.
* One message is one part unless it exceeds 160 characters. The function's
  message is well under that, which is deliberate.
* Supabase rate-limits OTP requests per hour per project. For a demo day, that is
  comfortable; for a launch, watch it.

---

## The one-line summary for the panel

> "Text delivery runs through a South African provider behind a Supabase hook, so
> the code generation and its rate limits stay in Supabase while the message costs
> a third of what an international provider charges."
