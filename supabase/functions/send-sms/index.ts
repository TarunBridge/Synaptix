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

interface SendSmsPayload {
  user: { id: string; phone: string }
  sms: { otp: string }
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
  const digits = raw.replace(/[^\d+]/g, '')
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
  const base = `${otp} is your Synaptix verification code. It expires in 5 minutes. Never share it.`
  return appHash ? `<#> ${base}\n${appHash}` : base
}

async function sendViaBulkSms(to: string, body: string): Promise<Response> {
  const id = Deno.env.get('BULKSMS_TOKEN_ID')
  const secret = Deno.env.get('BULKSMS_TOKEN_SECRET')
  if (!id || !secret) throw new Error('BULKSMS_TOKEN_ID / BULKSMS_TOKEN_SECRET are not set')

  return await fetch('https://api.bulksms.com/v1/messages', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${id}:${secret}`)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ to, body, encoding: 'TEXT' }),
  })
}

Deno.serve(async (req) => {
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

  const to = toE164(payload.user.phone ?? '')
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
