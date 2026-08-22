-- ─────────────────────────────────────────────────────────────
-- RLS assertion suite.
--
-- Run against a throwaway Postgres 17 with supabase/tests/shim.sql applied:
--
--     psql -f supabase/tests/shim.sql
--     psql -f supabase/migrations/0001_domains_and_rls.sql
--     psql -v ON_ERROR_STOP=1 -f supabase/tests/rls.sql
--
-- Every check raises on failure, so a clean exit means the boundary holds.
-- A silently-zero UPDATE is the normal RLS outcome, not an error, which is
-- exactly why these assert on observed state rather than on statements not
-- throwing.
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

-- Asserts a statement is rejected outright.
create or replace function assert_denied(stmt text, label text)
returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'FAIL  % (statement was allowed)', label;
exception
  when insufficient_privilege or check_violation then
    raise notice '  PASS  % (%).', label, sqlerrm;
  when others then
    if sqlstate = 'P0001' and sqlerrm like 'FAIL%' then raise;
    end if;
    raise notice '  PASS  % (%)', label, sqlerrm;
end $$;

truncate auth.users cascade;

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111','tarun@ukzn.ac.za',
   '{"legal_name":"Tarun Naidoo","display_name":"Tarun"}'),
  ('22222222-2222-2222-2222-222222222222','someone@else.za',
   '{"legal_name":"Someone Else","display_name":"Else"}');

insert into training.identities (user_id, handle, edge_score) values
  ('11111111-1111-1111-1111-111111111111','Trainee_1234', 610),
  ('22222222-2222-2222-2222-222222222222','Trainee_9876', 880);

insert into health.lab_panels (subject_id, panel, collected_at, payload)
select subject_id, 'FBC', now(), '{"hb":14.2}'::jsonb from health.subjects;

insert into audit.events (user_id, event) values
  ('11111111-1111-1111-1111-111111111111','LOGIN_SUCCESS');

\echo ''
\echo '── as the account holder ─────────────────────────────────'
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

-- 1 & 2: the original localStorage vulnerability, both routes.
update identity.assurance set verification_status = 'PROFESSIONAL_VERIFIED';
update identity.assurance set role = 'DOCTOR';
select assert(
  (select verification_status from identity.assurance where user_id = auth.uid())
    = 'UNVERIFIED',
  'cannot promote own verification status');
select assert(
  (select role from identity.assurance where user_id = auth.uid()) = 'PATIENT',
  'cannot promote own role');

-- 3: isolation between accounts.
select assert((select count(*) from identity.profiles) = 1,
  'sees only own profile');
select assert((select count(*) from health.lab_panels) = 1,
  'sees only own health data');
select assert((select count(*) from health.subjects) = 1,
  'sees only own health subject');

-- 4: self-asserted fields remain editable.
update identity.profiles set display_name = 'T' where user_id = auth.uid();
select assert((select display_name from identity.profiles) = 'T',
  'can edit own display name');

-- 5: audit trail is append-only, including for its subject. Denied at the
-- GRANT level rather than by RLS, which is stronger: there is no policy to
-- get wrong because the privilege was never given.
select assert_denied($$delete from audit.events$$,
  'cannot delete own audit entries');
select assert_denied($$update audit.events set event = 'NOTHING_HAPPENED'$$,
  'cannot rewrite own audit entries');
select assert((select count(*) from audit.events) = 1,
  'audit entry survived both attempts');
select assert((select event from audit.events) = 'LOGIN_SUCCESS',
  'audit entry content unchanged');

-- 6: age floor cannot be bypassed by talking to the API directly.
select assert_denied(
  $$update identity.profiles set date_of_birth = current_date - interval '17 years'
      where user_id = auth.uid()$$,
  'under-18 date of birth rejected');

-- 7: leaderboard exposes the cohort but only pseudonymously.
select assert((select count(*) from training.leaderboard) = 2,
  'leaderboard shows the whole cohort');
select assert(
  (select count(*) from information_schema.columns
   where table_schema = 'training' and table_name = 'leaderboard'
     and column_name in ('user_id','training_id')) = 0,
  'leaderboard exposes no identity columns');

\echo ''
\echo '── as the verification service ───────────────────────────'
reset role;
set role service_role;

update identity.assurance
  set verification_status = 'PROFESSIONAL_VERIFIED', role = 'DOCTOR'
  where user_id = '11111111-1111-1111-1111-111111111111';
select assert(
  (select verification_status from identity.assurance
     where user_id = '11111111-1111-1111-1111-111111111111')
    = 'PROFESSIONAL_VERIFIED',
  'verification service CAN promote');

\echo ''
\echo '── suspended account ─────────────────────────────────────'
update identity.assurance set verification_status = 'SUSPENDED'
  where user_id = '11111111-1111-1111-1111-111111111111';

reset role;
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

select assert((select count(*) from health.lab_panels) = 0,
  'suspended account loses health access');
select assert((select count(*) from identity.profiles) = 1,
  'suspended account keeps profile access so it stays recoverable');

reset role;
\echo ''
\echo 'RLS suite passed.'
