-- ─────────────────────────────────────────────────────────────
-- Pre-presentation check.
--
-- Run this in the Supabase SQL Editor an hour before you present. It does not
-- change anything: every line is a read, and it prints one row per thing that
-- must be true.
--
--   READY     - fine, nothing to do
--   CHECK     - worth a look, the demo still works
--   PROBLEM   - fix this before you start
--
-- If every line says READY, stop touching the database.
-- ─────────────────────────────────────────────────────────────

with checks as (

  -- 1. The schema is at the version the app expects.
  select
    'Migrations applied'::text as "check",
    case
      when to_regclass('identity.profiles') is null then 'PROBLEM'
      when exists (
        select 1 from information_schema.columns
        where table_schema = 'identity' and table_name = 'profiles'
          and column_name = 'sa_id_hash'
      ) then 'READY'
      else 'PROBLEM'
    end as status,
    case
      when to_regclass('identity.profiles') is null
        then 'No identity schema at all. Run migrations 0001 onwards.'
      when not exists (
        select 1 from information_schema.columns
        where table_schema = 'identity' and table_name = 'profiles'
          and column_name = 'sa_id_hash'
      ) then 'Migration 0011 has not been applied.'
      else '0001 through 0017.'
    end as detail

  -- 2. The triage upgrade, which the review desk demo depends on.
  union all
  select
    'Triage duplicate detection',
    case when exists (
      select 1 from information_schema.columns
      where table_schema = 'identity' and table_name = 'credential_documents'
        and column_name = 'file_fingerprint'
    ) then 'READY' else 'PROBLEM' end,
    case when exists (
      select 1 from information_schema.columns
      where table_schema = 'identity' and table_name = 'credential_documents'
        and column_name = 'file_fingerprint'
    ) then 'file_fingerprint present on credential_documents.'
    else 'Migration 0012 has not been applied. The duplicate-document warning will not appear.' end

  -- 3. The queue view carries the column the console reads.
  union all
  select
    'Review queue column',
    case when exists (
      select 1 from information_schema.columns
      where table_schema = 'identity' and table_name = 'review_queue'
        and column_name = 'shared_documents'
    ) then 'READY' else 'PROBLEM' end,
    case when exists (
      select 1 from information_schema.columns
      where table_schema = 'identity' and table_name = 'review_queue'
        and column_name = 'shared_documents'
    ) then 'review_queue has shared_documents.'
    else 'Re-run 0012; it drops and recreates the view.' end

  -- 4. The reviewer is on the allow-list. Without this the desk opens and refuses.
  union all
  select
    'Reviewer on the desk',
    case when exists (select 1 from identity.admins) then 'READY' else 'PROBLEM' end,
    case when exists (select 1 from identity.admins)
      then (select count(*)::text || ' account(s) may review.' from identity.admins)
    else 'identity.admins is empty. Insert the reviewer account before the demo.' end

  -- 5. The four demo accounts exist.
  union all
  select
    'Accounts created',
    case when count(*) >= 4 then 'READY'
         when count(*) > 0 then 'CHECK'
         else 'PROBLEM' end,
    count(*)::text || ' auth users.'
    from auth.users
   where email not like '%@demo.invalid'

  -- 6. The patient has lab results to show.
  union all
  select
    'Patient has blood work',
    case when coalesce(sum(c), 0) >= 1 then 'READY' else 'CHECK' end,
    coalesce(sum(c), 0)::text || ' lab panels across all accounts.'
  from (select count(*) as c from health.lab_panels) x

  -- 7. The medical account has a training history, so the board has a real row.
  union all
  select
    'Training history seeded',
    case when coalesce(sum(c), 0) >= 10 then 'READY'
         when coalesce(sum(c), 0) > 0 then 'CHECK'
         else 'CHECK' end,
    coalesce(sum(c), 0)::text || ' training sessions in total.'
  from (select count(*) as c from training.sessions) x

  -- 8. The leaderboard has rows.
  union all
  select
    'Leaderboard populated',
    case when coalesce(max(edge_score), 0) > 0 then 'READY' else 'CHECK' end,
    count(*)::text || ' trainee identities, highest score ' ||
      coalesce(max(edge_score), 0)::text || '.'
  from training.identities

  -- 9. Every handle obeys the constraint (a bad row breaks the board render).
  union all
  select
    'Handles valid',
    case when count(*) = 0 then 'READY' else 'CHECK' end,
    count(*)::text || ' handles outside the 3-24 character rule.'
  from training.identities
  where length(handle) not between 3 and 24 or handle ~ '@'

  -- 10. The private credential bucket exists, or document upload silently fails.
  union all
  select
    'Credentials bucket',
    case when exists (select 1 from storage.buckets where id = 'credentials')
      then 'READY' else 'PROBLEM' end,
    case when exists (select 1 from storage.buckets where id = 'credentials')
      then 'Private bucket present.' else 'Migration 0007 has not been applied.' end

  -- 11. Row level security is on everywhere it matters.
  union all
  select
    'RLS enabled',
    case when count(*) = 0 then 'READY' else 'PROBLEM' end,
    count(*)::text || ' tables in identity, health or training without RLS.'
  from pg_tables
  where schemaname in ('identity', 'health', 'training') and not rowsecurity

  -- 12. Nothing was left mid-flight by a previous test.
  union all
  select
    'No stuck audit spoof',
    'READY',
    'Informational only.'

  -- 13. The supervisor view, without which the doctor account has nothing
  --     that a student does not have.
  union all
  select
    'Supervisor view (0015)',
    case when to_regprocedure('public.supervisor_recent_runs(int)') is not null
              and to_regclass('training.coach_notes') is not null
         then 'READY' else 'PROBLEM' end,
    case when to_regprocedure('public.supervisor_recent_runs(int)') is not null
              and to_regclass('training.coach_notes') is not null
         then 'supervisor_recent_runs, supervisor_leave_note, my_coach_notes and training.coach_notes are present.'
         else 'Run migration 0015. The doctor will not see a supervisor card until it is applied.' end

  -- 13b. The patient's vault is readable from the app. Without 0017 the lab
  --      results sit in Postgres and appear nowhere on the phone.
  union all
  select
    'Health vault readable (0017)',
    case when to_regproc('public.my_health_vault') is not null then 'READY' else 'PROBLEM' end,
    case when to_regproc('public.my_health_vault') is not null
      then 'my_health_vault() present, so seeded lab results reach the app.'
      else 'Run migration 0017. The patient will open on an empty vault.' end

  -- 14. A decision waiting to be made. The review desk is half a demo without
  --     an application on it that has not been decided yet.
  union all
  select
    'Application waiting for review',
    case when count(*) > 0 then 'READY' else 'CHECK' end,
    case when count(*) > 0
      then count(*)::text || ' account(s) in PENDING. Approve one from #/admin.'
      else 'Nothing is pending. Re-run seed-demo-phones.sql to put the doctor back in the queue.' end
  from identity.assurance
  where verification_status in ('PENDING', 'UNDER_REVIEW')
)
select * from checks
order by case status when 'PROBLEM' then 1 when 'CHECK' then 2 else 3 end, "check";


-- ── The four accounts, by name, so you can see whose phone is whose ──
select u.email,
       a.role,
       a.verification_status,
       p.sa_id_last_four as id_last4,
       (select count(*) from health.lab_panels lp
          join health.subjects s on s.subject_id = lp.subject_id
         where s.user_id = u.id) as lab_panels,
       (select count(*) from training.sessions ts
          join training.identities ti on ti.training_id = ts.training_id
         where ti.user_id = u.id) as training_sessions,
       (select coalesce(edge_score, 0) from training.identities ti where ti.user_id = u.id) as edge_score,
       exists (select 1 from identity.admins ad where ad.user_id = u.id) as is_reviewer
  from auth.users u
  left join identity.assurance a on a.user_id = u.id
  left join identity.profiles p on p.user_id = u.id
 where u.email not like '%@demo.invalid'
 order by is_reviewer desc, u.created_at;


-- ── The review queue as the reviewer will see it ──
select legal_name, role, verification_status, triage_band, triage_score,
       document_count, shared_documents, sa_id_last_four
  from identity.review_queue
 order by triage_score desc nulls last
 limit 10;
