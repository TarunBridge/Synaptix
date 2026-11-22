// ─────────────────────────────────────────────────────────────
// Supabase Edge Function: what state is a signup address in?
//
// WHY THIS EXISTS
//   Supabase creates the auth user when an email code is *requested*, so backing out of
//   the code screen leaves a real row in auth.users. The client cannot tell that row
//   apart from a finished account by looking at Supabase alone, so it refused the
//   address and told the person they already had an account.
//
//   This function is the only place that knows the difference, because it is the only
//   place with the privileges to look: it reads identity.profiles.onboarding_completed
//   through the service role and returns one of three answers.
//
//     exists   - a finished account holds this address. Show the sign-in screen.
//     deleted  - a provisional row was found and removed. Carry on signing up.
//     none     - nothing here. Carry on signing up.
//
//   The service role key is injected by Supabase into every edge function. It is never
//   sent to the client and never appears in the app bundle.
//
// DEPLOY
//   supabase functions deploy signup-state --no-verify-jwt
//
// --no-verify-jwt because this runs before anyone is signed in; the request carries no
// identity by design. It reveals only whether an address has a *finished* account,
// which is the minimum any signup form discloses, and it deletes nothing except
// provisional rows for the address being asked about.
// ─────────────────────────────────────────────────────────────
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  let email = ''
  try {
    const body = await req.json() as { email?: string }
    email = (body.email ?? '').trim().toLowerCase()
  } catch {
    return json({ error: 'bad json' }, 400)
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return json({ state: 'none', note: 'invalid address - treated as new' })
  }

  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) {
    console.error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing')
    // Do not block signup because the helper is misconfigured: fall through to the
    // normal path, which will still work for a genuinely new address.
    return json({ state: 'none', note: 'signup-state not configured' })
  }

  const admin = createClient(url, key, { auth: { persistSession: false } })

  const { data, error } = await admin.rpc('reclaim_signup_rpc', { p_email: email })
  if (error) {
    console.error('reclaim_signup_rpc failed', error)
    return json({ state: 'none', note: 'lookup failed' })
  }

  return json({ state: data ?? 'none' })
})
