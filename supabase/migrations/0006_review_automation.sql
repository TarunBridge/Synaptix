-- ─────────────────────────────────────────────────────────────
-- 0006 - Triage automation, so a review desk can survive volume.
--
-- THE PROBLEM
--   One reviewer reading every application does not scale. At a few
--   hundred submissions the desk becomes the bottleneck, and a tired
--   human approving in bulk is far more dangerous than no automation at
--   all: rubber-stamping looks exactly like diligence in the audit log.
--
-- THE APPROACH
--   Automate the TRIAGE, never the trust decision.
--
--   Every application is scored against deterministic, inspectable rules.
--   The score sorts the queue and can AUTO-REJECT or AUTO-ESCALATE, but it
--   can never auto-verify. Granting a professional role stays a human act
--   with a named reviewer against it, because that is the decision with
--   real-world consequences if it is wrong.
--
--   What this buys: a desk of one can clear the obviously-incomplete and
--   the obviously-fraudulent automatically, and spend its attention on the
--   genuine middle.
--
-- WHY NOT AUTO-APPROVE THE CLEAN ONES
--   Because "clean" here means "the form was filled in convincingly". The
--   app cannot yet check a registration number against the HPCSA or SANC
--   register - that integration needs a contract and legal sign-off (open
--   item 7). Until it exists, a high score means "looks plausible", not
--   "is real", and auto-verifying on plausibility is precisely the failure
--   §3 is written to prevent.
--
-- RUN: SQL Editor -> paste ALL of it -> Run.
-- ─────────────────────────────────────────────────────────────

-- 1) Institutions we recognise. Membership raises confidence; absence is
--    not proof of anything, it just means a human should look.
create table if not exists identity.known_institutions (
  name        text primary key,
  country     text not null default 'ZA',
  kind        text not null default 'UNIVERSITY',
  added_at    timestamptz not null default now()
);

alter table identity.known_institutions enable row level security;

drop policy if exists known_institutions_read on identity.known_institutions;
create policy known_institutions_read on identity.known_institutions
  for select to authenticated using (true);

insert into identity.known_institutions (name, kind) values
  ('University of Cape Town', 'UNIVERSITY'),
  ('University of the Witwatersrand', 'UNIVERSITY'),
  ('Stellenbosch University', 'UNIVERSITY'),
  ('University of Pretoria', 'UNIVERSITY'),
  ('University of KwaZulu-Natal', 'UNIVERSITY'),
  ('University of the Free State', 'UNIVERSITY'),
  ('Sefako Makgatho Health Sciences University', 'UNIVERSITY'),
  ('Walter Sisulu University', 'UNIVERSITY'),
  ('Nelson Mandela University', 'UNIVERSITY')
on conflict (name) do nothing;

-- 2) Registry bodies, and which roles each legitimately covers.
create table if not exists identity.registry_bodies (
  code        text primary key,
  full_name   text not null,
  covers      identity.role[] not null
);

alter table identity.registry_bodies enable row level security;

drop policy if exists registry_bodies_read on identity.registry_bodies;
create policy registry_bodies_read on identity.registry_bodies
  for select to authenticated using (true);

insert into identity.registry_bodies (code, full_name, covers) values
  ('HPCSA', 'Health Professions Council of South Africa',
     array['DOCTOR','ALLIED_HEALTH']::identity.role[]),
  ('SANC',  'South African Nursing Council',
     array['NURSE']::identity.role[]),
  ('SAPC',  'South African Pharmacy Council',
     array['ALLIED_HEALTH']::identity.role[])
on conflict (code) do nothing;

-- 3) Triage verdict recorded per applicant.
create table if not exists identity.triage (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  score       int  not null,
  band        text not null check (band in ('AUTO_REJECT','NEEDS_INFO','REVIEW','FAST_TRACK')),
  reasons     text[] not null default '{}',
  scored_at   timestamptz not null default now()
);

alter table identity.triage enable row level security;

drop policy if exists triage_select_admin on identity.triage;
create policy triage_select_admin on identity.triage
  for select to authenticated using (identity.is_admin());

-- 4) The scoring function. Deterministic and inspectable on purpose: a
--    reviewer must be able to say exactly why an application scored what
--    it did, and an applicant must be able to be told.
create or replace function identity.score_application(subject uuid)
returns table (score int, band text, reasons text[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  pts      int := 50;           -- neutral starting point
  why      text[] := '{}';
  p        record;
  pr       record;
  docs     int;
  age_days numeric;
  dupes    int;
begin
  select * into p from identity.profiles where user_id = subject;
  select * into pr from identity.professional where user_id = subject;
  select count(*) into docs from identity.credential_documents where user_id = subject;

  -- Evidence supplied.
  if docs = 0 then
    pts := pts - 30; why := why || array['no supporting documents'];
  elsif docs = 1 then
    pts := pts + 5;  why := why || array['1 document supplied'];
  else
    pts := pts + 15; why := why || array[docs || ' documents supplied'];
  end if;

  -- Institution recognised.
  if pr.institution is null or length(trim(pr.institution)) = 0 then
    pts := pts - 20; why := why || array['no institution given'];
  elsif exists (select 1 from identity.known_institutions k
                 where lower(k.name) = lower(trim(pr.institution))) then
    pts := pts + 20; why := why || array['recognised institution'];
  else
    pts := pts - 5;  why := why || array['institution not on the known list'];
  end if;

  -- Registry body present, and appropriate to the claimed role.
  if pr.category = 'MEDICAL_STUDENT' then
    null;  -- students are confirmed by their institution, not a registry
  elsif pr.registry_body is null or length(trim(pr.registry_body)) = 0 then
    pts := pts - 20; why := why || array['no registry body for a qualified role'];
  elsif exists (select 1 from identity.registry_bodies b
                 where upper(b.code) = upper(trim(pr.registry_body))
                   and pr.category = any(b.covers)) then
    pts := pts + 20; why := why || array['registry body matches the claimed role'];
  else
    pts := pts - 25; why := why || array['registry body does not cover the claimed role'];
  end if;

  -- Plausible age for the claim. A qualified doctor at 19 is not
  -- impossible, but it is worth a human looking.
  if p.date_of_birth is not null then
    -- date - date yields an integer number of days in Postgres.
    age_days := (current_date - p.date_of_birth);
    if pr.category = 'DOCTOR' and age_days < 23 * 365 then
      pts := pts - 15; why := why || array['age is low for the claimed qualification'];
    end if;
  else
    pts := pts - 5; why := why || array['no date of birth'];
  end if;

  -- A name that looks like keyboard mash is a strong signal of a test or
  -- throwaway submission.
  if p.legal_name is null
     or length(trim(p.legal_name)) < 4
     or p.legal_name !~ '\s'
     or p.legal_name = 'Synaptix User' then
    pts := pts - 20; why := why || array['legal name looks incomplete'];
  end if;

  -- The same institution and registration claimed by several accounts.
  select count(*) into dupes
  from identity.professional o
  where o.user_id <> subject
    and o.institution is not distinct from pr.institution
    and o.registration_number is not null
    and o.registration_number is not distinct from pr.registration_number;
  if dupes > 0 then
    pts := pts - 40; why := why || array['registration number already claimed by another account'];
  end if;

  pts := greatest(0, least(100, pts));

  return query select
    pts,
    case
      when pts < 20 then 'AUTO_REJECT'
      when pts < 40 then 'NEEDS_INFO'
      when pts < 75 then 'REVIEW'
      else 'FAST_TRACK'
    end,
    why;
end $$;

revoke execute on function identity.score_application(uuid) from public, anon;
grant  execute on function identity.score_application(uuid) to authenticated;

-- 5) Run triage across every open application.
--
--    AUTO_REJECT and NEEDS_INFO are applied automatically: both are
--    reversible, neither grants anything, and both save the desk from
--    obviously incomplete work. FAST_TRACK is only a sort order - it is
--    still a human who verifies.
create or replace function identity.run_triage()
returns table (processed int, auto_rejected int, needs_info int, flagged int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        record;
  v        record;
  n        int := 0;
  rej      int := 0;
  info     int := 0;
  flag     int := 0;
begin
  if not identity.is_admin() then
    raise exception 'not a reviewer' using errcode = '42501';
  end if;

  for r in
    select a.user_id
    from identity.assurance a
    where a.user_type = 'MEDICAL'
      and a.identity_verified = false
      and a.verification_status in ('PENDING','UNDER_REVIEW')
  loop
    select * into v from identity.score_application(r.user_id);

    insert into identity.triage (user_id, score, band, reasons, scored_at)
    values (r.user_id, v.score, v.band, v.reasons, now())
    on conflict (user_id) do update
      set score = excluded.score, band = excluded.band,
          reasons = excluded.reasons, scored_at = excluded.scored_at;

    n := n + 1;

    if v.band = 'AUTO_REJECT' then
      perform identity.decide_review(
        r.user_id, 'REJECTED',
        'Automated triage: ' || array_to_string(v.reasons, '; '));
      rej := rej + 1;
    elsif v.band = 'NEEDS_INFO' then
      perform identity.decide_review(
        r.user_id, 'INFO_REQUIRED',
        'Automated triage: ' || array_to_string(v.reasons, '; '));
      info := info + 1;
    else
      flag := flag + 1;
    end if;
  end loop;

  return query select n, rej, info, flag;
end $$;

revoke execute on function identity.run_triage() from public, anon;
grant  execute on function identity.run_triage() to authenticated;

-- 6) Desk statistics, for the console overview.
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
    'pending',          (select count(*) from identity.assurance where verification_status = 'PENDING'),
    'under_review',     (select count(*) from identity.assurance where verification_status = 'UNDER_REVIEW'),
    'info_required',    (select count(*) from identity.assurance where verification_status = 'INFO_REQUIRED'),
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

-- 7) Queue view, now carrying the triage verdict.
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
    as document_count,
  t.score  as triage_score,
  t.band   as triage_band,
  t.reasons as triage_reasons
from identity.assurance a
join identity.profiles p on p.user_id = a.user_id
left join identity.professional pr on pr.user_id = a.user_id
left join identity.triage t on t.user_id = a.user_id
where a.user_type = 'MEDICAL';

grant select on identity.review_queue to authenticated;

-- 8) PostgREST wrappers.
create or replace function public.run_triage_rpc()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare r record;
begin
  select * into r from identity.run_triage();
  return jsonb_build_object(
    'processed', r.processed, 'auto_rejected', r.auto_rejected,
    'needs_info', r.needs_info, 'flagged', r.flagged);
end $$;

revoke execute on function public.run_triage_rpc() from public, anon;
grant  execute on function public.run_triage_rpc() to authenticated;

create or replace function public.desk_stats_rpc()
returns jsonb
language sql
security definer
set search_path = ''
stable
as $$ select identity.desk_stats(); $$;

revoke execute on function public.desk_stats_rpc() from public, anon;
grant  execute on function public.desk_stats_rpc() to authenticated;

-- 9) Bulk decision, for clearing a filtered batch in one audited action.
--    Deliberately REFUSES to grant trust in bulk: verifying many people at
--    once with a single click is the exact behaviour that makes a rubber
--    stamp indistinguishable from diligence.
create or replace function public.bulk_decide_rpc(
  subjects uuid[],
  outcome  text,
  note     text default null
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare s uuid; n int := 0;
begin
  if outcome in ('INSTITUTION_VERIFIED','PROFESSIONAL_VERIFIED') then
    raise exception 'verification must be granted one applicant at a time'
      using errcode = '42501';
  end if;

  foreach s in array subjects loop
    perform identity.decide_review(s, outcome, note);
    n := n + 1;
  end loop;

  return n;
end $$;

revoke execute on function public.bulk_decide_rpc(uuid[], text, text) from public, anon;
grant  execute on function public.bulk_decide_rpc(uuid[], text, text) to authenticated;
