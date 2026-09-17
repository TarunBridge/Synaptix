-- ─────────────────────────────────────────────────────────────
-- Adversarial suite — attack the schema, do not merely exercise it.
--
-- Every case here is a deliberate attempt to do something the design says is
-- impossible. Two of them found real vulnerabilities the first time they were
-- run: self-awarding a perfect Edge Score, and an audit table so locked down
-- the application could not write to it.
--
--     ./supabase/tests/run.sh adversarial
--
-- Deliberately NOT covered here, because they belong to layers this file
-- cannot see — see docs/v3/01-ADVERSARIAL-TESTING.md for where each lives:
--   · password / OTP brute force  → Supabase Auth rate limits
--   · session expiry, token forgery → GoTrue + JWT signature
--   · network loss, API timeout, retries → the client adapter
-- ─────────────────────────────────────────────────────────────
\set ON_ERROR_STOP on
\pset pager off
\pset tuples_only on
\pset format unaligned

create or replace function assert(cond boolean, label text)
returns void language plpgsql as $$
begin
  if cond then raise notice '  PASS  %', label;
  else raise exception 'FAIL  %', label; end if;
end $$;

create or replace function assert_denied(stmt text, label text)
returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'FAIL  % (statement was allowed)', label;
exception
  when others then
    if sqlstate = 'P0001' and sqlerrm like 'FAIL%' then raise; end if;
    raise notice '  PASS  % (%)', label, split_part(sqlerrm, E'\n', 1);
end $$;

truncate auth.users cascade;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001','attacker@x.za','{"legal_name":"Mal Ory","display_name":"Mal"}'),
  ('bbbbbbbb-0000-0000-0000-000000000002','victim@x.za','{"legal_name":"Vic Tim","display_name":"Vic"}');

insert into training.identities (user_id, handle) values
  ('aaaaaaaa-0000-0000-0000-000000000001','Trainee_1111'),
  ('bbbbbbbb-0000-0000-0000-000000000002','Trainee_2222');

insert into health.lab_panels (subject_id, panel, collected_at, payload)
select subject_id, 'FBC', now(), '{"hb":14.2}'::jsonb
from health.subjects where user_id = 'bbbbbbbb-0000-0000-0000-000000000002';

-- Capture the victim's internal ids BEFORE dropping privileges. The attacker
-- is assumed to know them — that is the whole point of testing whether
-- knowing an id is enough to use it.
select subject_id as victim_subject from health.subjects
  where user_id = 'bbbbbbbb-0000-0000-0000-000000000002' \gset
select training_id as victim_training from training.identities
  where user_id = 'bbbbbbbb-0000-0000-0000-000000000002' \gset

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

\echo ''
\echo '── privilege escalation ──────────────────────────────────'

-- Vertical: become something you are not.
update identity.assurance set role = 'SYNAPTIX_ADMIN';
update identity.assurance set verification_status = 'PROFESSIONAL_VERIFIED';
update identity.assurance set identity_verified = true;
select assert((select count(*) from identity.assurance
  where role <> 'PATIENT' or verification_status <> 'UNVERIFIED' or identity_verified) = 0,
  'cannot escalate role, verification or identity_verified');

-- Horizontal: reassign your own row to somebody else.
select assert_denied(
  $$update identity.profiles set user_id = 'bbbbbbbb-0000-0000-0000-000000000002'
      where user_id = auth.uid()$$,
  'cannot re-point own profile at another user');

-- Leaderboard cheat. This one was live until the suite caught it.
update training.identities set edge_score = 1000;
select assert((select coalesce(max(edge_score), 0) from training.identities) = 0,
  'cannot self-award an Edge Score');

\echo ''
\echo '── cross-tenant access ───────────────────────────────────'

select assert((select count(*) from identity.profiles) = 1, 'cannot read other profiles');
select assert((select count(*) from health.lab_panels) = 0, 'cannot read other health data');
select assert((select count(*) from identity.assurance) = 1, 'cannot enumerate other accounts');
select assert((select count(*) from training.sessions) = 0, 'cannot read other training sessions');

-- Write INTO someone else's vault using their real subject id.
--
-- The first version of this test did `insert ... select subject_id from
-- health.subjects where user_id = victim`, which inserted zero rows because
-- the SELECT was itself RLS-filtered — and therefore reported "allowed"
-- without proving anything. Handing the attacker the literal id is the only
-- version of this test that means something.
select assert_denied(
  format($$insert into health.lab_panels (subject_id, panel, collected_at, payload)
           values (%L, 'FORGED', now(), '{}'::jsonb)$$, :'victim_subject'),
  'cannot write into another vault');
select assert_denied(
  format($$insert into training.sessions (training_id, started_at, payload)
           values (%L, now(), '{"score":1000}'::jsonb)$$, :'victim_training'),
  'cannot inject sessions into another training identity');
-- NOT assert_denied: a SELECT filtered by RLS returns zero rows, it does not
-- raise. An earlier version wrapped this in assert_denied and "passed" on a
-- syntax error in the probe itself — a green tick proving nothing.
select assert(
  (select count(*) from health.lab_panels where subject_id = :'victim_subject'::uuid) = 0,
  'knowing a subject_id does not grant read access');

-- Create a profile row for a user that is not you.
select assert_denied(
  $$insert into identity.profiles (user_id, legal_name, display_name)
    values ('bbbbbbbb-0000-0000-0000-000000000002','Forged','Forged')$$,
  'cannot create a profile for another user');

\echo ''
\echo '── audit integrity ───────────────────────────────────────'

select app.audit_record('LOGIN_SUCCESS', 'SUCCESS', 'adversarial suite');
select assert((select count(*) from audit.events) = 1, 'app CAN write its own audit entry');
select assert((select user_id from audit.events) = auth.uid(),
  'audit entry is pinned to the caller');

-- The forgery route the definer function exists to close.
select assert_denied(
  $$insert into audit.events (user_id, event)
    values ('bbbbbbbb-0000-0000-0000-000000000002','FORGED_BY_ATTACKER')$$,
  'cannot forge an audit entry for another user');
select assert_denied($$delete from audit.events$$, 'cannot delete audit entries');
select assert_denied($$update audit.events set event = 'X'$$, 'cannot rewrite audit entries');

\echo ''
\echo '── injection ─────────────────────────────────────────────'

-- Stored as data, never executed. The point is that the tables still exist
-- afterwards and the value round-trips byte for byte.
update identity.profiles
   set legal_name = $q$Robert'); DROP TABLE identity.profiles;--$q$
 where user_id = auth.uid();
select assert(
  (select legal_name from identity.profiles) = $q$Robert'); DROP TABLE identity.profiles;--$q$,
  'SQL injection stored verbatim as data');
select assert(to_regclass('identity.profiles') is not null,
  'injection did not drop the table');

-- Same through jsonb, which is the surface people forget.
insert into health.lab_panels (subject_id, panel, collected_at, payload)
values (app.my_subject_id(), 'FBC', now(),
        jsonb_build_object('note', $q$'; delete from health.lab_panels; --$q$));
select assert((select count(*) from health.lab_panels) = 1,
  'injection through jsonb payload is inert');

\echo ''
\echo '── malformed and oversized input ─────────────────────────'

select assert_denied(
  $$update identity.profiles set display_name = '' where user_id = auth.uid()$$,
  'empty display name rejected');
select assert_denied(
  $$update identity.profiles set display_name = repeat('a', 500) where user_id = auth.uid()$$,
  'over-long display name rejected');
select assert_denied(
  $$update identity.profiles set date_of_birth = current_date - interval '17 years'
      where user_id = auth.uid()$$,
  'under-18 date of birth rejected');
select assert_denied(
  $$insert into health.lab_panels (subject_id, panel, collected_at, payload)
    values (app.my_subject_id(), 'FBC', now(),
            jsonb_build_object('blob', repeat('x', 200000)))$$,
  'oversized payload rejected');
select assert_denied(
  $$insert into identity.credential_documents (user_id, kind, filename, mime, size_bytes, storage_ref)
    values (auth.uid(), 'STUDENT_ID', 'huge.pdf', 'application/pdf', 999999999, 'private://x')$$,
  'over-10MB document rejected');
select assert_denied(
  $$insert into identity.credential_documents (user_id, kind, filename, mime, size_bytes, storage_ref)
    values (auth.uid(), 'NOT_A_KIND', 'x.pdf', 'application/pdf', 100, 'private://x')$$,
  'unknown document kind rejected');
select assert_denied(
  $$select app.audit_record('X', 'NOT_A_RESULT')$$,
  'invalid audit result rejected');

\echo ''
\echo '── duplicates and broken relationships ───────────────────'

reset role;
select assert_denied(
  $$insert into health.subjects (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001')$$,
  'cannot create a second health subject for one user');
select assert_denied(
  $$insert into training.identities (user_id, handle)
    values ('cccccccc-0000-0000-0000-000000000003','Trainee_3333')$$,
  'training identity for a non-existent user rejected');
-- A third account, because reusing the attacker's id here trips the user_id
-- unique constraint first and the handle constraint is never reached. The
-- earlier version of this test passed on the wrong error.
insert into auth.users (id, email) values ('dddddddd-0000-0000-0000-000000000004','third@x.za');
select assert_denied(
  $$insert into training.identities (user_id, handle)
    values ('dddddddd-0000-0000-0000-000000000004','Trainee_1111')$$,
  'duplicate leaderboard handle rejected');
select assert_denied(
  $$insert into training.identities (user_id, handle)
    values ('dddddddd-0000-0000-0000-000000000004','notahandle')$$,
  'malformed handle rejected');
select assert_denied(
  $$insert into health.lab_panels (subject_id, panel, collected_at, payload)
    values (gen_random_uuid(), 'FBC', now(), '{}'::jsonb)$$,
  'lab panel with an orphan subject_id rejected');

-- Deleting the account must not leave health or training data behind.
delete from auth.users where id = 'bbbbbbbb-0000-0000-0000-000000000002';
select assert((select count(*) from health.subjects
  where user_id = 'bbbbbbbb-0000-0000-0000-000000000002') = 0,
  'account deletion cascades to the health vault');
select assert((select count(*) from training.identities
  where user_id = 'bbbbbbbb-0000-0000-0000-000000000002') = 0,
  'account deletion cascades to training');
select assert((select count(*) from health.lab_panels) = 1,
  'cascade removed the deleted account lab panel, kept the survivor');

\echo ''
\echo '── derived score integrity ───────────────────────────────'

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

insert into training.sessions (training_id, started_at, payload)
values (app.my_training_id(), now(), '{"score": 700}'::jsonb);
select assert((select edge_score from training.identities) = 700,
  'Edge Score derives from a submitted session');

-- Absurd claims are clamped rather than trusted.
insert into training.sessions (training_id, started_at, payload)
values (app.my_training_id(), now(), '{"score": 999999}'::jsonb);
select assert((select edge_score from training.identities) <= 1000,
  'inflated session score is clamped to the 0..1000 range');

reset role;

\echo ''
\echo '── review desk: the applicant must never decide their own case ──'

-- Two actors: an applicant with a medical claim, and a reviewer.
insert into auth.users (id, email) values
  ('dddddddd-0000-0000-0000-000000000001', 'applicant@test'),
  ('dddddddd-0000-0000-0000-000000000002', 'reviewer@test')
on conflict (id) do nothing;

insert into identity.professional (user_id, category, institution, registry_body)
values ('dddddddd-0000-0000-0000-000000000001', 'NURSE', 'Test University', 'SANC')
on conflict (user_id) do nothing;

insert into identity.admins (user_id, note)
values ('dddddddd-0000-0000-0000-000000000002', 'test reviewer')
on conflict (user_id) do nothing;

-- Put the applicant in the state a real sign-up would produce. Done as
-- service_role, which is how the verification service itself writes, rather
-- than by forging the declare_role flag: that flag's safe envelope covers
-- role/user_type/status only, so including `experience` in the same
-- statement is (correctly) refused by reject_self_promotion().
set role service_role;
update identity.assurance
   set user_type = 'MEDICAL', role = 'NURSE', verification_status = 'PENDING',
       experience = 'MEDICAL_TRAINEE'
 where user_id = 'dddddddd-0000-0000-0000-000000000001';
reset role;

set role authenticated;
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000001';

-- 1. The applicant is not a reviewer.
select assert(not identity.is_admin(), 'an applicant is not on the review desk');

-- 2. They cannot add themselves to the desk.
do $$
begin
  begin
    insert into identity.admins (user_id) values ('dddddddd-0000-0000-0000-000000000001');
    perform assert(false, 'applicant must not be able to join the review desk');
  -- insufficient_privilege covers both the RLS refusal and the stricter
  -- table-grant refusal, depending on how the role was provisioned.
  exception when insufficient_privilege or check_violation then null;
  end;
end $$;
select assert(
  (select count(*) from identity.admins
    where user_id = 'dddddddd-0000-0000-0000-000000000001') = 0,
  'applicant is still not on the review desk');

-- 3. They cannot approve themselves through the RPC.
do $$
begin
  begin
    perform identity.decide_review(
      'dddddddd-0000-0000-0000-000000000001', 'PROFESSIONAL_VERIFIED', 'self');
    perform assert(false, 'self-approval must be refused');
  exception when insufficient_privilege then null;
  end;
end $$;

-- 4. They cannot write the status directly, even forging the flag.
select set_config('synaptix.reviewing', 'on', true);
update identity.assurance set verification_status = 'PROFESSIONAL_VERIFIED'
 where user_id = 'dddddddd-0000-0000-0000-000000000001';
select set_config('synaptix.reviewing', 'off', true);

select assert(
  (select verification_status from identity.assurance
    where user_id = 'dddddddd-0000-0000-0000-000000000001') = 'PENDING',
  'forging the reviewing flag does not verify the applicant');

-- 5. A reviewer CAN decide someone else's case.
reset role;
set role authenticated;
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000002';

select assert(identity.is_admin(), 'the reviewer is on the review desk');

select identity.decide_review(
  'dddddddd-0000-0000-0000-000000000001', 'PROFESSIONAL_VERIFIED',
  'Registration confirmed');

select assert(
  (select verification_status from identity.assurance
    where user_id = 'dddddddd-0000-0000-0000-000000000001')
    = 'PROFESSIONAL_VERIFIED',
  'a reviewer can verify another user');

select assert(
  (select count(*) from identity.review_events
    where user_id = 'dddddddd-0000-0000-0000-000000000001'
      and actor = 'dddddddd-0000-0000-0000-000000000002') = 1,
  'the decision is recorded against the deciding reviewer');

-- 6. Separation of duties: a reviewer may not decide their OWN case.
do $$
begin
  begin
    perform identity.decide_review(
      'dddddddd-0000-0000-0000-000000000002', 'PROFESSIONAL_VERIFIED', 'self');
    perform assert(false, 'a reviewer must not decide their own application');
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
\echo ''
\echo 'Adversarial suite passed.'
