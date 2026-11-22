-- ─────────────────────────────────────────────────────────────
-- The two refusals, for the live demo. Run these, in this order.
--
-- WHY THE OLD SNIPPET SAID "Success. No rows returned"
--   `set role authenticated` plus `request.jwt.claim.sub` left auth.uid() null, so
--   the update matched no rows. And even with a correct uid, an UPDATE with no
--   policy matches no rows rather than raising: row level security denies by making
--   rows invisible, not by throwing. The statement therefore returns success and the
--   trigger never runs.
--
--   So the demo shows both halves:
--     STEP 2  RLS       - as the user, you cannot even see somebody else's row
--     STEP 3  TRIGGER   - the write is refused outright, with the error to read out
--     STEP 4  AUDIT     - the trail has no update or delete policy, shown as a list
--
-- STEP 1 first, and paste the real uuid from your own project into 2 and 3.
-- ─────────────────────────────────────────────────────────────


-- ══ STEP 1 · pick an account ═════════════════════════════════
-- Run this on its own, copy one id, paste it into the lines marked PASTE.
select id, email, created_at
  from auth.users
 where email not like '%@demo.invalid'
 order by created_at
 limit 5;


-- ══ STEP 2 · RLS: you cannot see other people's rows ═════════
-- Expected: 0. Not an error - the rows are invisible to this user.
set request.jwt.claims = '{"sub":"PASTE-UUID-HERE","role":"authenticated"}';
set role authenticated;

select count(*) as other_people_i_can_see
  from identity.assurance
 where user_id <> 'PASTE-UUID-HERE';

select count(*) as my_own_row
  from identity.assurance
 where user_id = 'PASTE-UUID-HERE';

reset role;


-- ══ STEP 3 · the trigger refuses outright ═══════════════════
-- Run as the default role, NOT as authenticated.
--
-- This is the one to read out loud. Expected, in red:
--
--    ERROR:  assurance fields are set by the verification service,
--            not the account holder
--    SQL state: 42501
--
-- The trigger is the backstop: even a session that can see the row cannot change
-- these columns, and neither can the person who owns the database console.
update identity.assurance
   set role = 'SYNAPTIX_ADMIN'
 where user_id = 'PASTE-UUID-HERE';


-- ══ STEP 4 · the audit trail has no way out ═════════════════
-- Expected: one row, SELECT. No UPDATE policy, no DELETE policy, for anyone.
select cmd, policyname
  from pg_policies
 where schemaname = 'audit' and tablename = 'events'
 order by cmd;

-- And as a normal user, the trail shows only your own entries:
set request.jwt.claims = '{"sub":"PASTE-UUID-HERE","role":"authenticated"}';
set role authenticated;
select count(*) as audit_rows_i_can_see from audit.events;
reset role;


-- ══ STEP 5 · a role is not a permission ═════════════════════
-- The supervisor view is for a VERIFIED DOCTOR, and being claimed as one is
-- not enough. Run each block and read the error out loud.
--
-- 5a. As the medical student. Expected:
--       ERROR: supervisor tools need a verified doctor account (42501)
set request.jwt.claims = '{"sub":"PASTE-MEDICAL-UUID-HERE","role":"authenticated"}';
set role authenticated;
select count(*) from public.supervisor_recent_runs(5);
reset role;

-- 5b. As the doctor BEFORE the desk approves them - the account is DOCTOR and
--     still refused, because PENDING is not verified. Expected: the same error.
--     After the approval in STEP 6 the same call returns rows instead.
set request.jwt.claims = '{"sub":"PASTE-DOCTOR-UUID-HERE","role":"authenticated"}';
set role authenticated;
select count(*) from public.supervisor_recent_runs(5);
reset role;

-- 5c. And a note cannot be written by anyone who is not supervising. Expected:
--       ERROR: supervisor tools need a verified doctor account (42501)
set request.jwt.claims = '{"sub":"PASTE-MEDICAL-UUID-HERE","role":"authenticated"}';
set role authenticated;
select public.supervisor_leave_note(
  (select id from training.sessions limit 1),
  'A note the database should refuse');
reset role;


-- ══ STEP 6 · the approval the demo depends on ═══════════════
-- Do this in the app, not here: sign in at #/admin as the desk account, open
-- the doctor's application and verify it. That is the audited path -
-- identity.decide_review() records who decided, when, and from what status.
--
-- If the phone cannot reach the desk at all, the same state can be written
-- directly, which is what seed-demo-phones.sql does for the medical account:
--
--   set role service_role;
--   update identity.assurance
--      set verification_status = 'PROFESSIONAL_VERIFIED',
--          identity_verified = true, updated_at = now()
--    where user_id = 'PASTE-DOCTOR-UUID-HERE';
--   reset role;
--
-- That write leaves no reviewer in identity.review_events, so the desk will not
-- be able to say who approved it. Use it as a fallback, not as the demo.
--
-- After either route, sign in as the doctor and pull to refresh: the supervisor
-- card unlocks, and STEP 5b now returns rows instead of an error.


-- ══ Reset, so nothing after this is still impersonating a user ══
reset role;
