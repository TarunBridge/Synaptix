-- ─────────────────────────────────────────────────────────────
-- 0003 — Make new-user provisioning fail-safe (v2, hardened).
--
-- Fixes "Database error saving new user". Two problems addressed:
--   1) The 0002 `seed_assurance` trigger cast text → enum and failed:
--      "column vector user_type is of type identity.user_type but
--       expression is of type text"  /  "invalid input value for enum".
--      It is dropped here and must NEVER return.
--   2) The provisioned `identity.assurance` defaults are relied on but
--      were not always applied; we now set the enum values EXPLICITLY
--      (with proper casts) so the insert can never fail on a cast, and
--      we backfill a safe default row for any user that lacks one.
--
-- Fail-safe: each step is individually guarded; a failure logs a WARNING
-- and never blocks the user's sign-up.
--
-- RUN: SQL Editor → paste → Run (as its own query).
-- ─────────────────────────────────────────────────────────────

-- 1) Remove every trace of the buggy 0002 trigger/function, in safe order.
drop trigger if exists pseed_assurance on identity.profiles;
drop function if exists identity.seed_assurance();

-- 1b) The trigger executes as `supabase_auth_admin` (the GoTrue role).
--     SECURITY DEFINER with search_path='' does NOT grant it schema access,
--     so without these it cannot reach identity/health and every insert
--     fails. Idempotent.
grant usage on schema identity, health to supabase_auth_admin;
grant insert, select on identity.profiles, identity.assurance, health.subjects
  to supabase_auth_admin;

-- 2) Rebuild the provisioner with explicit enum casts and guarded steps.
create or replace function identity.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Self-asserted profile.
  begin
    insert into identity.profiles (user_id, legal_name, display_name)
    values (
      new.id,
      coalesce(nullif(trim(new.raw_user_meta_data ->> 'legal_name'), ''), 'Synaptix User'),
      coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'User'))
    on conflict (user_id) do nothing;
  exception when others then
    raise warning 'synaptix: profile provision failed for %: %', new.id, sqlerrm;
  end;

  -- System-concluded role. Defaults are expressed EXPLICITLY and cast to
  -- the enum types, so this cannot trip a text→enum cast error.
  begin
    insert into identity.assurance (user_id, user_type, role, verification_status, identity_verified)
    values (
      new.id,
      'PATIENT'::identity.user_type,
      'PATIENT'::identity.role,
      'UNVERIFIED'::identity.verification_status,
      false)
    on conflict (user_id) do nothing;
  exception when others then
    raise warning 'synaptix: assurance provision failed for %: %', new.id, sqlerrm;
  end;

  -- Pseudonymous health subject.
  begin
    insert into health.subjects (user_id) values (new.id)
    on conflict (user_id) do nothing;
  exception when others then
    raise warning 'synaptix: subject provision failed for %: %', new.id, sqlerrm;
  end;

  return new;
end $$;

-- 3) (Re)attach the trigger. Idempotent.
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function identity.handle_new_user();

-- 4) Backfill a safe default assurance row for any existing user that
--    somehow lacks one (e.g. created while the buggy trigger was live).
insert into identity.assurance (user_id, user_type, role, verification_status, identity_verified)
select u.id, 'PATIENT'::identity.user_type, 'PATIENT'::identity.role,
       'UNVERIFIED'::identity.verification_status, false
from auth.users u
left join identity.assurance a on a.user_id = u.id
where a.user_id is null
on conflict (user_id) do nothing;
