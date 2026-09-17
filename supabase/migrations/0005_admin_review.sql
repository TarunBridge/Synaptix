-- ─────────────────────────────────────────────────────────────
-- 0005 — A real review desk: admins, a submission queue, and the
--        removal of self-approval.
--
-- THE PROBLEM THIS FIXES
--   Verification was decided on the applicant's own Profile screen. A
--   trainee could press "professional verified" and promote themselves.
--   That is the single most serious authorisation flaw in the prototype:
--   the whole point of §3 is that a medical role is CONCLUDED BY THE
--   SYSTEM, never asserted by the account holder.
--
--   Migration 0004 already capped self-declaration at PENDING. This
--   migration supplies the other half: somebody other than the applicant
--   who can move PENDING to a decision, and a hard guarantee that the
--   applicant cannot.
--
-- THE MODEL
--   identity.admins          an explicit allow-list. Being in this table
--                            is the ONLY way to gain review rights.
--   identity.is_admin()      SECURITY DEFINER predicate used by policies.
--   identity.review_queue    a view over the pending submissions.
--   identity.decide_review() the one audited entry point for a decision.
--
-- WHY AN ALLOW-LIST TABLE AND NOT A ROLE ENUM VALUE
--   identity.role already has SYNAPTIX_ADMIN, but role lives in
--   identity.assurance, which the account holder can influence through
--   declare_role(). Deriving review rights from it would mean a user
--   could reach for admin by claiming it. 0004 blocks that specific
--   claim, but building authority on a field the subject can touch at
--   all is the wrong foundation. Membership of identity.admins is
--   writable only by service_role — i.e. from the Supabase dashboard or
--   a server process, never from the app.
--
-- RUN: SQL Editor → paste ALL of it → Run.
-- ─────────────────────────────────────────────────────────────

-- 1) The allow-list.
create table if not exists identity.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  granted_by uuid references auth.users(id),
  note       text
);

alter table identity.admins enable row level security;

-- 2) The predicate, defined BEFORE any policy references it.
--    SECURITY DEFINER so it can read identity.admins without the caller
--    needing rights on that table, which also avoids the recursive policy
--    problem where reading admins would require already being an admin.
create or replace function identity.is_admin()
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (select 1 from identity.admins a where a.user_id = auth.uid());
$$;

revoke execute on function identity.is_admin() from public, anon;
grant execute on function identity.is_admin() to authenticated;

-- An admin may see the roster. Nobody may write it with a user token:
-- there is deliberately NO insert/update/delete policy, so every write
-- must come from service_role.
drop policy if exists admins_select_self on identity.admins;
create policy admins_select_self on identity.admins
  for select to authenticated
  using (user_id = auth.uid() or identity.is_admin());

-- 3) Reviewers need to read the submissions they are judging.
--    Scoped strictly to the professional claim and the identity needed
--    to judge it. An admin still gets NO health data — that exclusion is
--    already in the RBAC matrix and nothing here widens it.
drop policy if exists professional_select_admin on identity.professional;
create policy professional_select_admin on identity.professional
  for select to authenticated
  using (identity.is_admin());

drop policy if exists profiles_select_admin on identity.profiles;
create policy profiles_select_admin on identity.profiles
  for select to authenticated
  using (identity.is_admin());

drop policy if exists assurance_select_admin on identity.assurance;
create policy assurance_select_admin on identity.assurance
  for select to authenticated
  using (identity.is_admin());

drop policy if exists credentials_select_admin on identity.credential_documents;
create policy credentials_select_admin on identity.credential_documents
  for select to authenticated
  using (identity.is_admin());

drop policy if exists review_events_select_admin on identity.review_events;
create policy review_events_select_admin on identity.review_events
  for select to authenticated
  using (identity.is_admin());

-- 4) The decision entry point.
--
--    SECURITY PROPERTIES, each enforced here rather than in the client:
--      * caller must be in identity.admins
--      * caller may NOT decide their own application (self-review is
--        refused even for an admin — separation of duties)
--      * only the four legitimate outcomes are reachable
--      * every decision writes an immutable review_events row naming the
--        deciding admin
create or replace function identity.decide_review(
  subject   uuid,
  outcome   text,
  note      text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  reviewer uuid := auth.uid();
  prev     identity.verification_status;
  next     identity.verification_status;
  verified boolean;
begin
  if reviewer is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  if not identity.is_admin() then
    raise exception 'not a reviewer' using errcode = '42501';
  end if;

  -- Separation of duties. An administrator with a professional claim of
  -- their own must have it judged by somebody else.
  if reviewer = subject then
    raise exception 'a reviewer cannot decide their own application'
      using errcode = '42501';
  end if;

  if outcome not in ('INSTITUTION_VERIFIED','PROFESSIONAL_VERIFIED',
                     'INFO_REQUIRED','REJECTED','UNDER_REVIEW') then
    raise exception 'unknown outcome %', outcome using errcode = '22023';
  end if;

  next     := outcome::identity.verification_status;
  verified := next in ('INSTITUTION_VERIFIED','PROFESSIONAL_VERIFIED');

  select a.verification_status into prev
  from identity.assurance a where a.user_id = subject;

  if prev is null then
    raise exception 'no such applicant' using errcode = 'P0002';
  end if;

  -- The backstop trigger refuses non-service_role writes to assurance.
  -- Raise the same transaction-local flag declare_role() uses; the
  -- trigger re-checks the resulting row, and section 5 below widens its
  -- safe envelope to include reviewer-set outcomes.
  perform set_config('synaptix.reviewing', 'on', true);

  update identity.assurance
     set verification_status = next,
         identity_verified   = verified or identity_verified,
         updated_at          = now()
   where user_id = subject;

  update identity.professional
     set verified_at = case when verified then now() else verified_at end,
         expires_at  = case when verified then now() + interval '365 days'
                            else expires_at end
   where user_id = subject;

  insert into identity.review_events (user_id, from_status, to_status, actor, note)
  values (subject, prev, next, reviewer, note);

  perform set_config('synaptix.reviewing', 'off', true);
end $$;

revoke execute on function identity.decide_review(uuid, text, text) from public, anon;
grant  execute on function identity.decide_review(uuid, text, text) to authenticated;

-- 5) Teach the backstop about reviewer decisions.
--    Same shape as the declare_role exemption from 0004: the flag is
--    transaction-local and unreachable through PostgREST, and the
--    RESULTING ROW is re-checked. A reviewer may set any legitimate
--    outcome; the account holder still cannot set any of them.
create or replace function identity.reject_self_promotion()
returns trigger
language plpgsql
as $$
begin
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  -- Reviewer decision, made through identity.decide_review().
  if coalesce(current_setting('synaptix.reviewing', true), '') = 'on'
     and new.verification_status in (
       'UNDER_REVIEW','INFO_REQUIRED','REJECTED',
       'INSTITUTION_VERIFIED','PROFESSIONAL_VERIFIED')
  then
    return new;
  end if;

  -- Self-declaration, made through public.declare_role().
  if coalesce(current_setting('synaptix.declaring_role', true), '') = 'on'
     and new.identity_verified = false
     and (
       (new.user_type = 'PATIENT'
        and new.role = 'PATIENT'
        and new.verification_status = 'UNVERIFIED')
       or
       (new.user_type = 'MEDICAL'
        and new.role in ('MEDICAL_STUDENT','DOCTOR','NURSE','ALLIED_HEALTH')
        and new.verification_status = 'PENDING')
     )
  then
    return new;
  end if;

  if new.role is distinct from old.role
     or new.verification_status is distinct from old.verification_status
     or new.identity_verified is distinct from old.identity_verified
     or new.user_type is distinct from old.user_type then
    raise exception
      'assurance fields are set by the verification service, not the account holder'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

-- 6) The queue an admin reads. A view keeps the join in one place and
--    exposes only what a reviewer needs to judge a claim.
create or replace view identity.review_queue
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
  pr.category,
  pr.created_at as submitted_at,
  (select count(*) from identity.credential_documents d where d.user_id = a.user_id)
    as document_count
from identity.assurance a
join identity.profiles p on p.user_id = a.user_id
left join identity.professional pr on pr.user_id = a.user_id
where a.user_type = 'MEDICAL';

grant select on identity.review_queue to authenticated;

-- 7) Promote your own account to reviewer.
--    Replace the address, then run. Left commented so applying this
--    migration never silently grants anyone review rights.
--
-- insert into identity.admins (user_id, note)
-- select id, 'bootstrap: first reviewer'
-- from auth.users where email = 'tarunbridge@gmail.com'
-- on conflict (user_id) do nothing;

-- ─────────────────────────────────────────────────────────────
-- 8) PostgREST wrappers.
--
--    supabase-js can only call functions in an exposed schema, and the
--    review logic deliberately lives in `identity`. These two thin
--    wrappers sit in `public` and simply forward. They add NO authority
--    of their own: identity.decide_review() re-checks the caller, so
--    calling the wrapper is exactly as safe as calling the function.
-- ─────────────────────────────────────────────────────────────
create or replace function public.is_admin_check()
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select identity.is_admin();
$$;

revoke execute on function public.is_admin_check() from public, anon;
grant  execute on function public.is_admin_check() to authenticated;

create or replace function public.decide_review_rpc(
  subject uuid,
  outcome text,
  note    text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Authority is enforced inside identity.decide_review().
  perform identity.decide_review(subject, outcome, note);
end $$;

revoke execute on function public.decide_review_rpc(uuid, text, text) from public, anon;
grant  execute on function public.decide_review_rpc(uuid, text, text) to authenticated;
