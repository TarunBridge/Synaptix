-- ─────────────────────────────────────────────────────────────
-- Make an existing account a reviewer on the review desk.
--
-- USE THIS WHEN
--   You deleted every user and need a working admin login again, or you want
--   a second reviewer. It does the two things an admin account consists of,
--   and nothing else:
--
--     1. membership of identity.admins   <- the ONLY source of review rights
--     2. role SYNAPTIX_ADMIN             <- what makes the app open the desk
--                                           at #/admin instead of a trainee
--                                           home screen
--
-- ORDER MATTERS
--   The account must already exist. This file cannot create one, because a
--   password is set by a person and not by SQL. Create it first, either:
--
--     a) in the app: sign up normally (Personal health is fine, the role is
--        overwritten below), or
--     b) Supabase -> Authentication -> Users -> Add user, with a password and
--        Auto Confirm User ticked.
--
--   Then put that email in the line below and run this whole file.
--
-- THE ADDRESS SHOULD NOT BE ANYBODY'S PERSONAL MAIL
--   Use a reserved domain that cannot receive mail, so the reviewer account is
--   tied to nobody: reviewer@synaptix.local is the address this project used
--   before. .local is reserved for mDNS (RFC 6762) and never routes, which is
--   the point - there is no inbox, no forwarding and no recovery mail.
--
--   Two consequences, both deliberate:
--     * create the account in the DASHBOARD, not in the app. In-app signup
--       sends a six-digit code, and a code cannot be delivered to a domain
--       that does not exist. The desk signs in with a password and an
--       authenticator, never with an emailed code, so the dashboard is the
--       right door for this account.
--     * "Auto Confirm User" must be ticked when you create it. Without that
--       the account stays unconfirmed, no confirmation mail can arrive, and
--       every sign-in is refused.
--
--   There is also no password recovery: recovery sends mail to a domain that
--   cannot receive it. The only way back in is this dashboard, which sets a
--   new password on the user row. Keep the password in a password manager.
--   Do not put it in this repository, in a script, or in a zip.
--
-- WHY THE `set role service_role` IS THERE
--   identity.reject_self_promotion() refuses any change to role or user_type
--   from a session that is not service_role. That trigger is the reason a
--   trainee cannot promote themselves from the app, so this file does not
--   weaken it - it raises the role for two statements and drops it again.
--   The SQL Editor runs as postgres, which is a member of service_role on a
--   hosted project. If that membership is missing the file tells you rather
--   than failing with a trigger error.
--
-- RUN: SQL Editor -> paste ALL of it -> Run. Safe to run twice.
-- ─────────────────────────────────────────────────────────────

-- ┌───────────────────────────────────────────────────────────┐
-- │  EDIT THIS ONE LINE                                        │
-- └───────────────────────────────────────────────────────────┘
select set_config('admin.email', 'you@example.com', false);


-- ─────────────────────────────────────────────────────────────
-- 1) Find the account, and refuse clearly if it is not there yet.
-- ─────────────────────────────────────────────────────────────
do $$
declare
  addr text := nullif(btrim(coalesce(current_setting('admin.email', true), '')), '');
  uid  uuid;
begin
  if addr is null or addr = 'you@example.com' then
    raise exception 'Put the admin account''s email address in the set_config line at the top of this file, then run it again.';
  end if;

  select id into uid from auth.users where lower(email) = lower(addr) limit 1;

  if uid is null then
    raise exception 'No account exists for %. Create it first - sign up in the app, or Supabase -> Authentication -> Users -> Add user with Auto Confirm User ticked - then run this file again.', addr;
  end if;

  -- Handed to part 2.
  perform set_config('admin.uid', uid::text, false);
  raise notice 'Found % as %', addr, uid;
end $$;


-- ─────────────────────────────────────────────────────────────
-- 2) Grant the desk. This is the permission; everything else is dressing.
--
--    identity.admins has no client write policy at all (0005), so this insert
--    is the one and only way in, and it cannot be done from a phone.
-- ─────────────────────────────────────────────────────────────
insert into identity.admins (user_id, note)
select current_setting('admin.uid', true)::uuid, 'bootstrap: made by make-admin.sql'
on conflict (user_id) do nothing;


-- ─────────────────────────────────────────────────────────────
-- 3) Give it the role, so the app sends it to the desk.
--
--    Two ways to become a reviewer, and both are needed: the table grants the
--    right, the role decides where the app opens. An account with the table row
--    and no role can still open #/admin by URL; an account with the role and no
--    table row gets an empty desk and a refusal.
-- ─────────────────────────────────────────────────────────────
do $$
begin
  if not pg_has_role(current_user, 'service_role', 'member') then
    raise exception
      'This session cannot become service_role, so it cannot write the role column. The desk membership in part 2 was still written, so #/admin will work by URL. To finish, run part 3 as a role that is a member of service_role, or set the role from the Supabase dashboard.';
  end if;
end $$;

set role service_role;

do $$
declare
  uid uuid := current_setting('admin.uid', true)::uuid;
begin
  update identity.assurance
     set user_type = 'ADMIN',
         role = 'SYNAPTIX_ADMIN',
         updated_at = now()
   where user_id = uid;

  /*
   * The profile is marked as finished.
   *
   * onboarding_completed is what the app's shell gate reads before it will show
   * anything but the signup screen (migration 0013). A reviewer made in the
   * dashboard has never been through that flow, so without this line the app
   * sends them to the welcome screen every time they sign in - the desk is
   * reachable at #/admin, but the normal door loops.
   *
   * The experience stays PATIENT: an administrator has no health vault and no
   * drills in the RBAC matrix; the desk is the whole job.
   */
  update identity.profiles
     set experience = 'PATIENT',
         onboarding_completed = true,
         updated_at = now()
   where user_id = uid;
end $$;

reset role;


-- ─────────────────────────────────────────────────────────────
-- 4) Prove it worked. This is what you should see.
--
--    email | role | user_type | desk_member
--    you@  | SYNAPTIX_ADMIN | ADMIN | t
-- ─────────────────────────────────────────────────────────────
select
  u.email,
  a.role,
  a.user_type,
  a.verification_status,
  exists (select 1 from identity.admins ad where ad.user_id = u.id) as desk_member,
  (select count(*) from identity.admins) as reviewers_on_the_desk
from auth.users u
left join identity.assurance a on a.user_id = u.id
where u.id = current_setting('admin.uid', true)::uuid;


-- ─────────────────────────────────────────────────────────────
-- WHAT TO DO NEXT
--   1. On the phone: sign out, then sign in at the login screen with the
--      shield button marked Admin under "Synaptix staff", or open #/admin.
--   2. If the desk opens and says you are not a reviewer, the sign-in happened
--      before part 2 ran. Sign out and back in: the check runs at sign-in.
--   3. If the app opens on a trainee home screen instead of the desk, the role
--      was not written - read the notice part 3 printed.
--
-- WHAT NOT TO DO
--   Do not verify this account's own application, and do not give it a
--   professional role. A reviewer cannot decide their own application - the
--   desk refuses it, which is the separation-of-duties rule in 0005 working.
--
-- TO REMOVE A REVIEWER LATER
--   delete from identity.admins
--    where user_id = (select id from auth.users where email = 'you@example.com');
--   The role can stay; without the table row the desk refuses on every read.
-- ─────────────────────────────────────────────────────────────
