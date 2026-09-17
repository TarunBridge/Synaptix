# Making authentication real

Status: schema and RLS built and tested. Client wiring not started.

---

## Where the security boundary is today

There isn't one. That is the honest summary.

The OTP logic in `src/lib/crypto.ts` is genuinely correct - 5 minute TTL,
single-use invalidation, 5-attempt lockout, 3-resend cap, codes stored hashed.
Password hashing is real PBKDF2-SHA256 at 210k iterations. The RBAC matrix in
`src/lib/rbac.ts` is a real policy table. **The logic is right; the placement is
wrong.** All of it runs in the browser against two `localStorage` keys, so:

```js
localStorage.setItem('synaptix.state.v1', JSON.stringify({
  ...state, identity: { ...identity, verificationStatus: 'PROFESSIONAL_VERIFIED' }
}))
```

...makes you a verified doctor. `devCode` is printed on screen because there is
nothing to send it from.

So this is not "wire up an SMS provider". It is "introduce a server that owns
the truth, and demote the client to asking it politely".

---

## What is already done

`supabase/migrations/0001_domains_and_rls.sql` - the schema, with the v2 domain
separation carried into Postgres schemas rather than just table names:

| Schema | Holds | Keyed by |
|---|---|---|
| `identity` | profile, assurance, professional credentials | `auth.users.id` |
| `health` | labs, breathing, symptoms | pseudonymous `subject_id` |
| `training` | training identity, sessions, Edge Score | pseudonymous `training_id` |
| `audit` | append-only event log | `auth.users.id`, nullable |

There is deliberately **no foreign key from `training` to `health`**. A dump of
one does not join to the other.

### The one idea the schema is built around

A user may edit what they **say** about themselves, and may never edit what the
system has **concluded** about them.

That is why identity is split into two tables. `identity.profiles` holds name,
photo and date of birth - theirs to change. `identity.assurance` holds role and
verification status - no `UPDATE` policy exists for account holders at all, and
a trigger rejects the write even if someone later adds one by mistake. Only
`service_role`, the verification desk, can move it.

### Verified, not assumed

`supabase/tests/rls.sql` asserts 16 properties against a real Postgres 17.
A silently-zero `UPDATE` is the normal RLS outcome rather than an error, so it
asserts on observed state, not on statements failing to throw:

```
PASS  cannot promote own verification status
PASS  cannot promote own role
PASS  sees only own profile
PASS  sees only own health data
PASS  cannot delete own audit entries (permission denied for table events)
PASS  under-18 date of birth rejected
PASS  leaderboard exposes no identity columns
PASS  verification service CAN promote
PASS  suspended account loses health access
PASS  suspended account keeps profile access so it stays recoverable
```

Writing that suite immediately paid for itself: it caught that the migration
granted schema usage to `authenticated` but not `service_role`, which would
have left the review desk unable to verify anyone. Supabase grants
`service_role` broadly on `public` but not on custom schemas.

To run it you need Postgres 17 (or `supabase start`, which ships it):

```bash
psql -f supabase/tests/shim.sql                        # stand-in for auth.users, auth.uid()
psql -f supabase/migrations/0001_domains_and_rls.sql
psql -v ON_ERROR_STOP=1 -f supabase/tests/rls.sql
```

---

## Two things only you can provide

**A domain you control.** Passkeys are bound to a Relying Party ID, which must
be a real domain serving `/.well-known/assetlinks.json` over HTTPS. A free
Vercel, Netlify or Cloudflare Pages subdomain is fine. **Choose it before anyone
enrols a passkey - changing the RP ID invalidates every existing passkey.**

**An SMS account.** See the costing below.

Everything else can be built without either.

---

## The order to do this in

Deliberately staged so each step is independently testable, and so the two
things with external dependencies come last.

### Stage 1 - Supabase project, schema, email/password + email OTP

No plugin, no domain, no money. Gets the security boundary in place, which is
the part that actually matters.

1. Create the project. **Postgres 17+** - passkeys in stage 4 require it and
   you cannot upgrade in place easily.
2. Run the migration.
3. Project Settings -> API -> **Exposed schemas**: add `identity`, `health`,
   `training`, `audit`. Without this every query 404s.
4. Authentication -> Hooks -> **Custom Access Token** -> `custom_access_token_hook`.
   Puts role and verification into the JWT so the client can read them without a
   round trip - and so it cannot lie about them.
5. Authentication -> Providers -> Email: enable **Confirm email**, set OTP length 6
   and expiry 300s to match the existing UI copy.

Supabase's free tier includes ~3 emails/hour on their shared SMTP, which is
enough to prove the flow and useless for anything else. Add your own SMTP
(Resend and Postmark both have free tiers) under Project Settings -> Auth -> SMTP.

Then delete `devCode` from `OtpChallenge` and the "Prototype - code shown for
testing" card in `Onboarding.tsx`. When that card is gone and login still works,
stage 1 is real.

### Stage 2 - Authenticator app (TOTP)

Free on all Supabase plans, entirely server-side, no external dependency. This
is the cheapest genuine MFA factor you will add:

```ts
const { data } = await supabase.auth.mfa.enroll({ factorType: 'totp' })
// data.totp.qr_code is an SVG data URL - render it directly
const { data: c } = await supabase.auth.mfa.challenge({ factorId: data.id })
await supabase.auth.mfa.verify({ factorId: data.id, challengeId: c.id, code })
```

Your MFA screen already lists "Authenticator app · Time-based codes". This makes
that row true. Do it before SMS - it is less work and better security.

### Stage 3 - SMS OTP

Supabase's built-in phone providers are Twilio, MessageBird, Vonage and
Textlocal. None are priced for South Africa. Twilio to a ZA mobile is roughly
**$0.045 ≈ R0.85 per message**. (I quoted R0.20-0.40 earlier - that is the local
reseller rate, not Twilio's. The correction matters at volume.)

Local providers - BulkSMS, SMSPortal, Clickatell, Africa's Talking - are
typically **R0.20-0.35** for low volume. To use one, take the **Send SMS Hook**:
Supabase still generates and validates the OTP, and your Edge Function only
delivers it. You keep Supabase's security properties and roughly 60% of the cost.

`supabase/functions/send-sms/index.ts` is written and ready. It verifies the
webhook signature, normalises to E.164 with a ZA default, and posts to BulkSMS.

Enable under Authentication -> Hooks -> Send SMS, type HTTPS, pointing at the
deployed function. Free and Pro plans both include it.

### Stage 4 - Passkeys

Genuinely the hard one, and the reason it is last. Three prerequisites, none of
which are optional.

**Supabase shipped passkeys in beta on 28 May 2026** - native, no third-party
service needed. Enable under Authentication -> Passkeys, then opt in client-side:

```ts
createClient(url, key, { auth: { experimental: { passkey: true } } })
```

**Prerequisite A - Capacitor 8.** Both maintained Capacitor passkey plugins
(`@capawesome/capacitor-passkeys`, `@capgo/capacitor-passkey`) declare
`@capacitor/core >= 8.0.0`. You are on 7. The Capacitor 8 CLI needs Node ≥ 22,
which the dev machine now has. This upgrade goes **on its own branch** - the Android
build has only just started working and this is the single change most likely to
break it again.

**Prerequisite B - the WebView cannot do WebAuthn.** `navigator.credentials` is
not available in an Android embedded WebView; the call has to reach the native
Credential Manager. `@capgo/capacitor-passkey` has an `autoShimWebAuthn()` that
patches `navigator.credentials.create/get` to forward to native - which would
let Supabase's own SDK ceremony work unchanged. That is the path to try
first.

**Prerequisite C - the Android origin.** This is the detail that catches people
out. An Android app does not report your website as the origin. It reports:

```json
{ "origin": "android:apk-key-hash:i785YGGJMKRF89cJHnsbBQ-K_a8k6_HrLj0TiAn8eVk" }
```

Supabase supports this - Relying Party Origins accepts `android:apk-key-hash:`
entries, up to 5. You need **two**, because debug and release APKs are signed
with different certificates and therefore produce different hashes. Get them
with:

```bash
keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android
```

...then base64url-encode the SHA-256 fingerprint. Configure:

- **RP ID**: `yourdomain.com`
- **RP Origins**: `https://yourdomain.com`, `android:apk-key-hash:<debug>`,
  `android:apk-key-hash:<release>`

And host `assetlinks.json` at `https://yourdomain.com/.well-known/assetlinks.json`
with the same fingerprints and package name `za.co.synaptix.app`.

Test on a **real device** with a screen lock and Google Password Manager set up.
The emulator needs Play Services and a Google account.

---

## What happens to the existing code

Not a rewrite. `src/lib/crypto.ts` becomes smaller and more honest:

| Keep | Delete | Why |
|---|---|---|
| `scorePassword` | `hashPassword`, `verifyPassword`, `randomSalt` | Client-side hashing is theatre once a server exists. Supabase uses bcrypt server-side. |
| `maskCredential` | `issueOtp`, `validateOtp`, `generateOtpCode` | Supabase generates and validates; the client only submits. |
| `PASSWORD_ALGO` (as a display string) | `generateRecoveryCodes` | Supabase MFA owns recovery. |

`src/lib/rbac.ts` **stays exactly as it is** and keeps its existing comment:

> the client copy exists only to pre-empt the UI, never to grant access

That is now literally true. The RLS policies are the enforcement; `can()` just
stops the UI offering buttons that would fail. Keeping both in step is the price
of a responsive interface, and the RLS suite is what stops them drifting.

The screens should not change at all. Put a `src/lib/auth/` adapter behind the
same function signatures `app.ts` already exposes, so `Onboarding.tsx` and
`Login.tsx` keep calling `createAccount(draft)` and never learn Supabase exists.

---

## Cost, realistically

| Item | Free tier | When you pay |
|---|---|---|
| Supabase | 50,000 MAU, 500MB DB | Above that, or Pro at $25/mo |
| Email (Resend) | 3,000/month | Beyond that |
| TOTP | Unlimited | Never |
| SMS (BulkSMS ZA) | - | ~R0.25/message from message one |
| Passkeys | Included | Never |
| Domain | Vercel/Netlify subdomain | Only if you want a custom one |

For a university project the realistic bill is **the SMS credit and nothing
else**. Load R100 and you have ~400 messages, which is far more than a
demonstration needs.

---

## The chosen approach

Stages 1 and 2 in one sitting. That gets you a real security boundary, real
email OTP, and real TOTP - which is already a defensible auth story for a
write-up, with zero external cost and no native work.

Then decide whether stage 4 is worth a Capacitor 8 upgrade. It is the most
impressive thing in this list and the most likely to eat a weekend.
