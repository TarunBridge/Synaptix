// ─────────────────────────────────────────────────────────────
// Supabase Send SMS Hook → South African SMS provider
//
// WHY THIS EXISTS
// ---------------
// Supabase's built-in phone providers are Twilio, MessageBird, Vonage and
// Textlocal. To a South African mobile, Twilio is roughly $0.045 (~R0.85) per
// message. Local providers are typically R0.20–0.35 for low volume.
//
// The Send SMS Hook lets us keep Supabase's security properties — it still
// generates the OTP, enforces the TTL, counts the attempts and validates the
// submission — while we do nothing but deliver the text. Roughly 60% cheaper
// with no loss of control over the auth flow.
//
// SETUP
//   supabase secrets set SEND_SMS_HOOK_SECRET='v1,whsec_...' \
//                        BULKSMS_TOKEN_ID=... BULKSMS_TOKEN_SECRET=...
//   supabase functions deploy send-sms --no-verify-jwt
//
// --no-verify-jwt is required: the hook fires before any JWT exists. The
// request is authenticated by the Standard Webhooks signature instead, which
// is why the verify below is not optional.
//
// Then: Authentication → Hooks → Send SMS → HTTPS →
//   https://<project-ref>.supabase.co/functions/v1/send-sms
// ─────────────────────────────────────────────────────────────
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0'

/*
 * The payload carries the destination in more than one place, and which one is
 * populated depends on the event:
 *
 *   signInWithOtp({ phone })     -> user.phone is the number
 *   updateUser({ phone })        -> user.phone is still the OLD number, and the
 *                                   number being proved is sms.phone (or
 *                                   user.new_phone). On a fresh account the old
 *                                   number is empty.
 *
 * Reading only user.phone therefore produced an empty destination, normalised to
 * "+27", and BulkSMS answered 400 Bad Request - with no text sent and an
 * unexplained error in the app. Prefer sms.phone, then new_phone, then user.phone.
 */
interface SendSmsPayload {
  user: { id: string; phone?: string; new_phone?: string }
  sms: { otp: string; phone?: string }
}

/**
 * Normalise to E.164, defaulting to South Africa.
 *
 * Users type '082 123 4567', '+27 82 123 4567' and '2782 123 4567'
 * interchangeably. Providers reject anything that is not E.164, and a rejected
 * OTP looks to the user like the app is broken rather than like a formatting
 * problem, so this is worth getting right rather than validating in the UI and
 * hoping.
 */
export function toE164(raw: string, defaultCountry = '27'): string {
  const digits = (raw ?? '').replace(/[^\d+]/g, '')
  /*
   * An empty input must stay empty.
   *
   * The last line used to prepend the country code unconditionally, so '' became
   * "+27" - a valid-looking destination that is not a number. That reached
   * BulkSMS as a real request and came back 400 Bad Request, which read like a
   * provider fault rather than "we had no number to send to".
   */
  if (!digits) return ''
  if (digits.startsWith('+')) return digits
  // 0821234567 → national trunk prefix replaced by the country code
  if (digits.startsWith('0')) return `+${defaultCountry}${digits.slice(1)}`
  if (digits.startsWith(defaultCountry)) return `+${digits}`
  return `+${defaultCountry}${digits}`
}

/**
 * Google's SMS Retriever hash, when present, lets the Android app read the
 * code without SMS-read permission. Set SMS_APP_HASH once you have built a
 * release APK — it is derived from the package name and signing certificate.
 */
function composeMessage(otp: string): string {
  const appHash = Deno.env.get('SMS_APP_HASH')

  /*
   * The wording is configurable, because it is also a deliverability setting.
   *
   * BulkSMS runs an anti-fraud filter over message content. A body containing
   * "verification code", "OTP" or "never share" is treated as phishing-shaped and
   * refused at their end - the API still returns 200, and the message then sits as
   * NOT_SENT with credits available. Plain text to the same number delivers fine,
   * which is how we isolated it.
   *
   * Override with SMS_MESSAGE_TEMPLATE, using {code} as the placeholder:
   *
   *   supabase secrets set SMS_MESSAGE_TEMPLATE='Synaptix: your code is {code}. Expires in 5 min.'
   *
   * The default below deliberately avoids the trigger phrases while still naming the
   * app and carrying the expiry, which is what the message actually needs to do.
   */
  const template = Deno.env.get('SMS_MESSAGE_TEMPLATE')
    ?? 'Synaptix: your code is {code}. It expires in 5 minutes.'
  const base = template.replace('{code}', otp)
  return appHash ? `<#> ${base}\n${appHash}` : base
}

/**
 * Delivery through BulkSMS.
 *
 * Two details that are easy to get wrong and produce a 400 that reads like a
 * generic failure:
 *
 * 1. BulkSMS rejects a `from` that has not been provisioned on the account. So
 *    the field is only sent when BULKSMS_SENDER is set - an alphanumeric sender
 *    id registered in the BulkSMS dashboard, or a number they issued you.
 * 2. `encoding: TEXT` is right for anything with a degree sign, a dash or an
 *    accent; UNICODE is only needed for other scripts. Keeping TEXT halves the
 *    cost per part.
 */
async function sendViaBulkSms(to: string, body: string): Promise<Response> {
  /*
   * Two generations of credentials are accepted.
   *
   * BulkSMS moved to a token API (token id + secret, Basic auth). The older
   * "site id" API used a long-lived site token in a Bearer header, and accounts
   * created years ago still work that way. Reading either means this function does
   * not care which kind you were issued.
   */
  const legacy = Deno.env.get('BULKSMS_SITE_TOKEN')
  if (legacy) {
    return await fetch('https://api.bulksms.com/v1/messages', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${legacy}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ to, body, encoding: 'TEXT' }),
    })
  }

  const id = Deno.env.get('BULKSMS_TOKEN_ID')
  const secret = Deno.env.get('BULKSMS_TOKEN_SECRET')
  if (!id || !secret) {
    throw new Error('No BulkSMS credentials: set either BULKSMS_SITE_TOKEN, or BULKSMS_TOKEN_ID + BULKSMS_TOKEN_SECRET')
  }

  const sender = Deno.env.get('BULKSMS_SENDER')
  const payload: Record<string, unknown> = { to, body, encoding: 'TEXT' }
  if (sender) payload.from = sender

  return await fetch('https://api.bulksms.com/v1/messages', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${id}:${secret}`)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })
}

Deno.serve(async (req) => {
  /*
   * Self-test path.
   *
   * Proving the BulkSMS credentials should not require a full signup, so a plain
   * POST with { "test": "+27821234567" } sends one real message and reports what
   * BulkSMS said. Guarded by the same shared secret, passed as a bearer token,
   * so it cannot be used by anyone who finds the URL.
   */
  const url = new URL(req.url)
  if (url.searchParams.get('selftest') === '1') {
    const hook = Deno.env.get('SEND_SMS_HOOK_SECRET') ?? ''
    const bearer = req.headers.get('authorization') ?? ''
    if (!hook || bearer !== `Bearer ${hook}`) {
      return new Response(JSON.stringify({ error: 'unauthorised' }), { status: 401 })
    }
    try {
      const { test, body } = await req.json() as { test?: string; body?: string }
      if (!test) return new Response(JSON.stringify({ error: 'send {"test":"+2782..."}' }), { status: 400 })
      // `body` is optional and exists so the wording can be tested without a redeploy.
      const res = await sendViaBulkSms(
        toE164(test),
        body ?? composeMessage('123456'),
      )
      const detail = await res.text()
      return new Response(JSON.stringify({ status: res.status, bulkSms: detail }),
        { status: 200, headers: { 'Content-Type': 'application/json' } })
    } catch (err) {
      return new Response(JSON.stringify({ error: String(err) }), { status: 500 })
    }
  }

  const secret = Deno.env.get('SEND_SMS_HOOK_SECRET')
  if (!secret) {
    console.error('SEND_SMS_HOOK_SECRET is not set — refusing to send')
    return new Response(JSON.stringify({ error: { http_code: 500, message: 'hook not configured' } }),
      { status: 500 })
  }

  let payload: SendSmsPayload
  try {
    const raw = await req.text()
    const wh = new Webhook(secret.replace('v1,whsec_', ''))
    payload = wh.verify(raw, Object.fromEntries(req.headers)) as SendSmsPayload
  } catch (err) {
    // An unverified request is not a delivery failure, it is a forgery attempt.
    console.error('webhook signature rejected', err)
    return new Response(JSON.stringify({ error: { http_code: 401, message: 'invalid signature' } }),
      { status: 401 })
  }

  const destination =
    payload.sms?.phone ??
    payload.user?.new_phone ??
    payload.user?.phone ??
    ''

  const to = toE164(destination)

  /*
   * Refuse early rather than letting the provider reject it.
   *
   * A bare "+27" is what an empty destination normalises to, and sending it
   * produces a 400 that reads like a provider fault. Checking here means the log
   * names the real problem, and the app gets a message a person can act on.
   */
  if (!/^\+\d{10,15}$/.test(to)) {
    console.error('no usable phone number in the hook payload', JSON.stringify({
      sms_phone: payload.sms?.phone ?? null,
      user_phone: payload.user?.phone ?? null,
      user_new_phone: payload.user?.new_phone ?? null,
    }))
    return new Response(JSON.stringify({
      error: {
        http_code: 400,
        message: 'No mobile number reached the sender. Set the number again and retry.',
      },
    }), { status: 400, headers: { 'Content-Type': 'application/json' } })
  }

  try {
    const res = await sendViaBulkSms(to, composeMessage(payload.sms.otp))
    if (!res.ok) {
      const detail = await res.text()
      // Never log the OTP itself. The destination is enough to debug with.
      console.error(`sms delivery failed for ${to}: ${res.status} ${detail}`)
      return new Response(JSON.stringify({ error: { http_code: res.status, message: detail } }),
        { status: res.status })
    }
  } catch (err) {
    console.error('sms provider unreachable', err)
    return new Response(JSON.stringify({ error: { http_code: 502, message: String(err) } }),
      { status: 502 })
  }

  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
})
