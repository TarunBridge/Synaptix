-- ─────────────────────────────────────────────────────────────
-- 0014 - An abandoned signup must not leave an account behind.
--
-- THE FLAW
--   Supabase creates the auth user the moment an email code is *requested*, not when
--   it is verified. Backing out of the code screen therefore left a real row in
--   auth.users with no password, no confirmation and no finished onboarding - and the
--   next attempt with the same address saw that row and refused, telling the person
--   they "already have an account" for an account they never completed.
--
-- WHAT CAN AND CANNOT BE CHANGED
--   The row is created by Supabase Auth before our code runs, so no client change can
--   prevent its creation. What we control is its lifetime, and whether it counts as an
--   account. Two rules fix the visible behaviour:
--
--     1. An account only *counts* when identity.profiles.onboarding_completed is true.
--        Until then it is a provisional row, not an account.
--     2. A provisional row is deleted when the person comes back, so restarting a
--        signup always starts clean. Anything left behind is purged by age.
--
--   The alternative - issuing the code ourselves and creating the user only at the
--   end through the Admin API - removes the provisional row entirely, at the cost of
--   owning email delivery and losing Supabase's rate limiting. That is a larger change
--   and it is documented in docs/SIGNUP-INTEGRITY.md as the next step, not hand-waved
--   here.
--
-- RUN: SQL Editor -> paste ALL of it -> Run. Idempotent.
-- ─────────────────────────────────────────────────────────────

-- 1) What state is this address in?
create or replace function identity.signup_state(p_email text)
returns table (user_id uuid, completed boolean, confirmed boolean)
language sql
security definer
set search_path = ''
as $$
  select au.id,
         coalesce(p.onboarding_completed, false) as completed,
         au.email_confirmed_at is not null as confirmed
    from auth.users au
    left join identity.profiles p on p.user_id = au.id
   where lower(au.email) = lower(trim(p_email))
   limit 1;
$$;

revoke execute on function identity.signup_state(text) from public, anon, authenticated;
grant  execute on function identity.signup_state(text) to service_role;

-- 2) Reclaim the address for a new attempt.
--
--    'exists'  - a finished account holds this address. The person should sign in.
--    'deleted' - a provisional row was found and removed. Start again cleanly.
--    'none'    - nothing here. Start.
create or replace function identity.reclaim_signup(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
begin
  select * into s from identity.signup_state(p_email);
  if s.user_id is null then
    return 'none';
  end if;

  if s.completed then
    return 'exists';
  end if;

  /*
   * Provisional, so remove it.
   *
   * The delete cascades through identity, health and training, and through Supabase's
   * own mfa_factors and sessions. It is deliberately unconditional on age: if somebody
   * is standing at the signup screen now, the row they left minutes ago is exactly the
   * one blocking them.
   */
  delete from auth.users where id = s.user_id;
  return 'deleted';
end $$;

revoke execute on function identity.reclaim_signup(text) from public, anon, authenticated;
grant  execute on function identity.reclaim_signup(text) to service_role;

-- 3) Purge anything nobody came back for.
create or replace function identity.purge_abandoned_signups(p_hours int default 24)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  with victims as (
    delete from auth.users au
     using identity.profiles p
     where p.user_id = au.id
       and p.onboarding_completed = false
       and au.created_at < now() - ((greatest(p_hours, 1))::text || ' hours')::interval
    returning au.id
  )
  select count(*) into n from victims;
  return n;
end $$;

revoke execute on function identity.purge_abandoned_signups(int) from public, anon, authenticated;
grant  execute on function identity.purge_abandoned_signups(int) to service_role;

-- 4) PostgREST wrappers, so the edge function can reach them.
--
--    service_role only, on purpose. A wrapper callable by `authenticated` would let one
--    account holder delete another person's provisional row.
create or replace function public.reclaim_signup_rpc(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('role', true) <> 'service_role' then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  return identity.reclaim_signup(p_email);
end $$;

revoke execute on function public.reclaim_signup_rpc(text) from public, anon, authenticated;
grant  execute on function public.reclaim_signup_rpc(text) to service_role;

create or replace function public.purge_abandoned_signups_rpc(p_hours int default 24)
returns int
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('role', true) <> 'service_role' then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  return identity.purge_abandoned_signups(p_hours);
end $$;

revoke execute on function public.purge_abandoned_signups_rpc(int) from public, anon, authenticated;
grant  execute on function public.purge_abandoned_signups_rpc(int) to service_role;

-- 5) Housekeeping view, so the state of the estate is visible at a glance.
create or replace view identity.signup_states
with (security_invoker = true) as
select au.email,
       au.created_at,
       au.email_confirmed_at is not null as confirmed,
       coalesce(p.onboarding_completed, false) as completed,
       case
         when coalesce(p.onboarding_completed, false) then 'account'
         when au.email_confirmed_at is null then 'provisional - code requested, never verified'
         else 'provisional - verified, onboarding unfinished'
       end as state
  from auth.users au
  left join identity.profiles p on p.user_id = au.id;

grant select on identity.signup_states to service_role;

-- 6) Run the purge once now, so today's ghosts are cleared before the demo.
do $$
declare n int;
begin
  select identity.purge_abandoned_signups(1) into n;
  raise notice 'Purged % abandoned signup row(s) older than an hour.', n;
end $$;

-- ─────────────────────────────────────────────────────────────
-- AFTER RUNNING THIS
--   Deploy the signup-state edge function, then rebuild the app. Without the rebuild,
--   the client still asks Supabase whether an address exists, which sends a code as a
--   side effect and cannot distinguish a provisional row from a real account.
--
--     supabase functions deploy signup-state --no-verify-jwt
-- ─────────────────────────────────────────────────────────────
