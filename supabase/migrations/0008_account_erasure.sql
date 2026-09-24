-- ─────────────────────────────────────────────────────────────
-- 0008 - Let an account delete itself, so "Reset prototype data"
--        actually returns a clean slate.
--
-- THE PROBLEM
--   Reset called auth.mfa.unenroll() for each factor. Supabase requires an
--   AAL2 session to remove a VERIFIED factor, and after a fresh app launch
--   the restored session is AAL1. Every unenrol therefore failed, the
--   client swallowed the error, and the authenticator stayed attached to
--   the account. The next sign-up then collided with it:
--     A factor with the friendly name "" for this user already exists
--   Resetting could not clear the very thing the tester most needed to
--   re-test.
--
--   Chasing AAL2 is the wrong fix. It would mean demanding a TOTP code in
--   order to throw the account away, which is both hostile and circular
--   when the authenticator is exactly what the user has lost or wants rid
--   of.
--
-- THE APPROACH
--   Delete the auth user. Everything hangs off auth.users with
--   ON DELETE CASCADE - profiles, assurance, professional, credential
--   documents, triage, admins, health subjects, training, and Supabase's
--   own auth.mfa_factors and auth.sessions. One delete, nothing left
--   behind, no assurance level required.
--
-- WHY THIS IS NOT A BACK DOOR
--   It operates solely on auth.uid() - there is no user_id argument, so a
--   caller can only ever erase themselves. Deleting your own account is a
--   right, not a privilege: POPIA s24 and the equivalent GDPR Article 17
--   both require it, and it is the one destructive action that needs no
--   elevation because the subject and the actor are the same person.
--
--   It is deliberately NOT available to anon, and it writes an audit row
--   naming the account before the row disappears.
--
-- RUN: SQL Editor -> paste ALL of it -> Run.
-- ─────────────────────────────────────────────────────────────

create or replace function public.erase_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  -- Recorded before the cascade, and deliberately NOT tied to the user row
  -- by foreign key: audit.events.user_id is ON DELETE SET NULL, so the
  -- entry survives the erasure it describes.
  insert into audit.events (user_id, event, result, detail)
  values (uid, 'ACCOUNT_DELETED', 'SUCCESS', 'self-service erasure');

  -- Cascades through every table that references auth.users, including
  -- Supabase's own auth.mfa_factors, auth.identities and auth.sessions.
  delete from auth.users where id = uid;
end $$;

revoke execute on function public.erase_my_account() from public, anon;
grant  execute on function public.erase_my_account() to authenticated;

-- The audit row must outlive the user it names, or the log would quietly
-- lose every deletion it is supposed to record.
do $$
begin
  if exists (
    select 1 from information_schema.table_constraints
    where constraint_schema = 'audit' and table_name = 'events'
      and constraint_name = 'events_user_id_fkey'
  ) then
    alter table audit.events drop constraint events_user_id_fkey;
    alter table audit.events
      add constraint events_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete set null;
  end if;
end $$;
