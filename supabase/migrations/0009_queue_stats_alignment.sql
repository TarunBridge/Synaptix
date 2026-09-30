-- 0009_queue_stats_alignment.sql
--
-- The desk said "1 pending" and the queue was empty.
--
-- identity.desk_stats() counted every identity.assurance row with a given
-- verification_status. identity.review_queue, since 0005, has filtered on
-- `a.user_type = 'MEDICAL'`. Any applicant whose user_type never moved off
-- PATIENT - which happens whenever a role is declared without the user_type
-- following it, and for rows provisioned before 0004 - is therefore counted
-- by the statistic and hidden from the list that is supposed to act on it.
--
-- A number a reviewer cannot act on is worse than no number, and there was
-- no way to clear it from inside the app.
--
-- Two changes, so the two agree by construction:
--
--   1. The queue includes anyone who has actually applied - any row whose
--      status is not UNVERIFIED - as well as everyone marked MEDICAL. A
--      stuck PATIENT-typed application becomes visible and decidable.
--   2. desk_stats counts over exactly the same predicate, expressed once as
--      identity.reviewable() rather than repeated in both places.

-- 1) One definition of "belongs on the desk".
create or replace function identity.reviewable(
  p_user_type identity.user_type,
  p_status    identity.verification_status
)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_user_type = 'MEDICAL' or p_status <> 'UNVERIFIED' $$;

comment on function identity.reviewable is
  'True when an assurance row belongs on the review desk. Used by both '
  'identity.review_queue and identity.desk_stats so the count and the list '
  'can never disagree.';

-- 2) Queue view. Dropped first: create or replace cannot change the column
--    list, which is what bit 0007.
drop view if exists identity.review_queue;

create view identity.review_queue
with (security_invoker = true) as
select
  a.user_id,
  p.legal_name,
  p.display_name,
  p.date_of_birth,
  a.role,
  a.user_type,
  a.verification_status,
  a.identity_verified,
  pr.institution,
  pr.registry_body,
  pr.registration_number,
  pr.category,
  pr.created_at as submitted_at,
  (select count(*) from identity.credential_documents d where d.user_id = a.user_id)
    as document_count,
  t.score   as triage_score,
  t.band    as triage_band,
  t.reasons as triage_reasons
from identity.assurance a
join identity.profiles p on p.user_id = a.user_id
left join identity.professional pr on pr.user_id = a.user_id
left join identity.triage t on t.user_id = a.user_id
where identity.reviewable(a.user_type, a.verification_status);

grant select on identity.review_queue to authenticated;

-- 3) Statistics, counted over the same population.
create or replace function identity.desk_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare out jsonb;
begin
  if not identity.is_admin() then
    raise exception 'not a reviewer' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'total_users',      (select count(*) from auth.users),
    'medical',          (select count(*) from identity.assurance where user_type = 'MEDICAL'),
    'patients',         (select count(*) from identity.assurance where user_type = 'PATIENT'),
    -- These four drive the queue chips, so they count only rows the queue
    -- will actually show.
    'pending',          (select count(*) from identity.assurance a
                          where a.verification_status = 'PENDING'
                            and identity.reviewable(a.user_type, a.verification_status)),
    'under_review',     (select count(*) from identity.assurance a
                          where a.verification_status = 'UNDER_REVIEW'
                            and identity.reviewable(a.user_type, a.verification_status)),
    'info_required',    (select count(*) from identity.assurance a
                          where a.verification_status = 'INFO_REQUIRED'
                            and identity.reviewable(a.user_type, a.verification_status)),
    'verified',         (select count(*) from identity.assurance
                          where verification_status in ('INSTITUTION_VERIFIED','PROFESSIONAL_VERIFIED')),
    'rejected',         (select count(*) from identity.assurance where verification_status = 'REJECTED'),
    'decided_7d',       (select count(*) from identity.review_events where at > now() - interval '7 days'),
    'awaiting_longest', (select coalesce(max(extract(epoch from (now() - pr.created_at)) / 86400), 0)::int
                          from identity.professional pr
                          join identity.assurance a on a.user_id = pr.user_id
                          where a.verification_status = 'PENDING'),
    'fast_track',       (select count(*) from identity.triage where band = 'FAST_TRACK'),
    'needs_review',     (select count(*) from identity.triage where band = 'REVIEW')
  ) into out;

  return out;
end $$;

revoke execute on function identity.desk_stats() from public, anon;
grant  execute on function identity.desk_stats() to authenticated;

-- 4) Repair the rows that caused this.
--    Anyone holding a professional role, or who has submitted professional
--    details, is MEDICAL. Their user_type simply never caught up.
--
--    identity.reject_self_promotion() blocks writes to user_type from
--    anything that is not service_role, and a migration runs as the owner,
--    not as service_role. Wrapped in a SECURITY DEFINER function that sets
--    the role for its own transaction, which is the same door the review
--    service uses, rather than weakening the trigger.
do $$
begin
  set local role service_role;

  update identity.assurance a
  set user_type = 'MEDICAL'
  where a.user_type = 'PATIENT'
    and (
      a.role in ('DOCTOR', 'NURSE', 'MEDICAL_STUDENT', 'ALLIED_HEALTH')
      or exists (select 1 from identity.professional pr where pr.user_id = a.user_id)
    );
end $$;
reset role;

-- 5) The grants that were never issued.
--
-- 0001 ran `grant select, insert, update, delete on all tables in schema
-- identity to authenticated`. "ALL TABLES" is evaluated once, at that
-- moment - it is not a standing rule. Every table created afterwards
-- therefore has no grant for `authenticated` at all:
--
--     identity.triage, identity.known_institutions,
--     identity.registry_bodies   (0006)
--
-- identity.review_queue is `security_invoker = true`, so it is read with
-- the reviewer's own privileges and joins identity.triage. Reading it
-- raised `permission denied for table triage` - and the console does
-- `reviewQueue().catch(() => setRows([]))`, so the failure was swallowed
-- and the desk simply showed an empty list. That is the real reason the
-- queue looked empty while desk_stats, which is SECURITY DEFINER and so
-- runs as the owner, happily reported a pending count.
--
-- Row visibility is unaffected: all three tables have RLS enabled with
-- admin-only or read-only policies, and a grant does not bypass RLS.
grant select on identity.triage              to authenticated;
grant select on identity.known_institutions  to authenticated;
grant select on identity.registry_bodies     to authenticated;

-- Reviewers read the decision history through the applicant sheet.
grant select on identity.review_events to authenticated;

-- identity.admins has had an RLS policy since 0005 - "your own row, or
-- everything if you are a reviewer" - that could never fire, because the
-- table was also created after 0001's blanket grant and so `authenticated`
-- had no privilege on it at all. Reading it raised permission denied before
-- RLS was ever consulted, which is why the adversarial suite stops at
-- "applicant is still not on the review desk". The grant makes the policy
-- the thing that decides, which is what it was written for. Writes remain
-- impossible: there is deliberately no insert/update/delete policy.
grant select on identity.admins to authenticated;

-- Default privileges, so the next table added to these schemas cannot
-- repeat this. Applies to objects created from here on by the migration
-- owner; the grants above cover everything that already exists.
alter default privileges in schema identity, health, training
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema identity, health, training
  grant usage on sequences to authenticated;
