-- ─────────────────────────────────────────────────────────────
-- 0013 - An account that has not finished signing up can do nothing.
--
-- THE FAILURE THIS FIXES
--   Supabase creates the auth user the moment an email code is requested, and
--   verifying that code returns a real session. Our client then called
--   hydrateFromSupabase(), which set `authenticated: true` and
--   `onboardingComplete: true` unconditionally - so a person who went back one
--   screen mid-signup and retried could end up inside the app on an account that
--   had never finished onboarding: no documents, no consent, no verification.
--
--   That is a design fault, not a typo. The client was asked "is this account
--   usable?" and it answered "yes" for any session at all.
--
-- THE FIX, IN TWO HALVES
--   1. identity.profiles.onboarding_completed, false when the account is created,
--      true only when the client finishes the flow. Existing rows are backfilled
--      to true, because they are already in use.
--   2. The database refuses health and training data to an account whose flag is
--      false. So even if the client is wrong, bypassed or tampered with, an
--      unfinished account reads nothing. The app is no longer the boundary.
--
-- RUN: SQL Editor -> paste ALL of it -> Run. Idempotent.
-- ─────────────────────────────────────────────────────────────

-- 1) The flag.
alter table identity.profiles
  add column if not exists onboarding_completed boolean not null default false;

comment on column identity.profiles.onboarding_completed is
  'False until the signup flow is finished. Gates health and training access, so '
  'an abandoned or half-finished account cannot read data even with a live session.';

-- Every account that already exists is in use, so none of them should be locked
-- out by this migration.
update identity.profiles set onboarding_completed = true
 where onboarding_completed = false;

-- 2) The predicate the policies use. STABLE so it is evaluated once per statement.
create or replace function app.onboarded()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select p.onboarding_completed from identity.profiles p where p.user_id = auth.uid()),
    false
  );
$$;

grant execute on function app.onboarded() to authenticated;

-- 3) Health: every policy gains "and the account is finished".
--
--    Dropped and recreated rather than altered, because a policy body cannot be
--    changed in place. The conditions are the ones from 0001 with one term added,
--    so nothing is loosened.
do $$
declare t text;
begin
  foreach t in array array['lab_panels','breathing_recordings','symptom_checkins'] loop
    execute format('drop policy if exists %1$s_select_own on health.%1$s', t);
    execute format('drop policy if exists %1$s_write_own on health.%1$s', t);
    execute format('drop policy if exists %1$s_update_own on health.%1$s', t);
    execute format('drop policy if exists %1$s_delete_own on health.%1$s', t);

    execute format($f$
      create policy %1$s_select_own on health.%1$s
        for select to authenticated
        using (subject_id = app.my_subject_id() and not app.is_locked_out() and app.onboarded());
      create policy %1$s_write_own on health.%1$s
        for insert to authenticated
        with check (subject_id = app.my_subject_id() and not app.is_locked_out() and app.onboarded());
      create policy %1$s_update_own on health.%1$s
        for update to authenticated
        using (subject_id = app.my_subject_id() and not app.is_locked_out() and app.onboarded());
      create policy %1$s_delete_own on health.%1$s
        for delete to authenticated
        using (subject_id = app.my_subject_id() and not app.is_locked_out() and app.onboarded());
    $f$, t);
  end loop;
end $$;

-- The subject row itself, so an unfinished account cannot even learn its own id.
drop policy if exists health_subject_select_own on health.subjects;
create policy health_subject_select_own on health.subjects
  for select to authenticated
  using (user_id = auth.uid() and app.onboarded());

-- 4) Training: same treatment.
drop policy if exists training_identity_select_own on training.identities;
create policy training_identity_select_own on training.identities
  for select to authenticated
  using (user_id = auth.uid() and app.onboarded());

drop policy if exists training_sessions_select_own on training.sessions;
create policy training_sessions_select_own on training.sessions
  for select to authenticated
  using (training_id = app.my_training_id() and app.onboarded());

drop policy if exists training_sessions_insert_own on training.sessions;
create policy training_sessions_insert_own on training.sessions
  for insert to authenticated
  with check (training_id = app.my_training_id() and app.onboarded());

-- 5) Diagnostics. Run this any time to see who is half-finished.
create or replace view identity.incomplete_accounts
with (security_invoker = true) as
select u.id, u.email, u.created_at,
       p.onboarding_completed,
       a.role, a.verification_status
  from auth.users u
  left join identity.profiles p on p.user_id = u.id
  left join identity.assurance a on a.user_id = u.id
 where coalesce(p.onboarding_completed, false) = false;

revoke all on identity.incomplete_accounts from anon;
grant select on identity.incomplete_accounts to authenticated;

-- ─────────────────────────────────────────────────────────────
-- AFTER RUNNING THIS: rebuild the app. The client now writes
-- onboarding_completed = true when the flow finishes, and refuses to treat an
-- unfinished account as signed in. Without the rebuild, every new signup will be
-- bounced back to onboarding, because nothing sets the flag.
-- ─────────────────────────────────────────────────────────────
