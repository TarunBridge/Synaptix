-- ─────────────────────────────────────────────────────────────
-- 0011 - South African ID binding for every account
--
-- WHY
--   A lab result is health data about a specific person. An email
--   proves you control an inbox, not that you are Naledi Dlamini
--   born 2001-04-12. Without an ID binding a fake email + forged
--   document passes the old checks, and a lab could push results
--   to the wrong account with no way to detect it.
--
-- WHAT
--   identity.profiles gains three columns:
--     sa_id_hash      the SHA-256 of the 13-digit SA ID (never the plain ID)
--     sa_id_last_four the last four digits, for masked display
--     sa_id_verified  whether a reviewer has matched it to an ID document
--
--   Only the hash is stored so a table dump does not leak ID numbers.
--   The hash is unique where present, so one person cannot hold two
--   accounts with the same ID undetected. Masked display uses last-four
--   only (•••• •• 1234), mirroring registration_number handling.
--
-- POPIA
--   SA ID is Special Personal Information (s26). It is collected with
--   explicit consent (the consent step), for the purpose of linking
--   the account to a lab subject, and is erasable via erase_my_account()
--   which cascades through identity.profiles. Plain ID is never logged.
-- ─────────────────────────────────────────────────────────────

-- Add columns idempotently
alter table identity.profiles
  add column if not exists sa_id_hash text,
  add column if not exists sa_id_last_four text,
  add column if not exists sa_id_verified boolean not null default false;

-- Constraints: hash is 64 hex chars, last_four is 4 digits
do $$ begin
  alter table identity.profiles
    add constraint sa_id_hash_fmt check (sa_id_hash is null or sa_id_hash ~ '^[0-9a-f]{64}$');
exception when duplicate_object then null; end $$;

do $$ begin
  alter table identity.profiles
    add constraint sa_id_last_four_fmt check (sa_id_last_four is null or sa_id_last_four ~ '^\d{4}$');
exception when duplicate_object then null; end $$;

-- One person, one account: hash unique where not null.
-- Using index not constraint so multiple nulls are allowed.
create unique index if not exists profiles_sa_id_hash_unique
  on identity.profiles (sa_id_hash) where sa_id_hash is not null;

-- Admin review needs to read the masked value; owner can read their own.
-- Existing policies: profiles_select_own (owner) only. Add admin read path.
do $$ begin
  create policy profiles_select_admin on identity.profiles
    for select to authenticated
    using (identity.is_admin());
exception when duplicate_object then null; end $$;

-- Ensure erase_my_account still wipes everything via auth.users cascade.
-- identity.profiles is ON DELETE CASCADE, so no change needed; audit entry
-- for deletion already survives (ON DELETE SET NULL). Document intent:
comment on column identity.profiles.sa_id_hash is
  'SHA-256 of 13-digit SA ID. Unique where present; never store plain ID. POPIA s26.';
comment on column identity.profiles.sa_id_last_four is
  'Last 4 of SA ID for masked display (e.g. •••• •• 1234).';
comment on column identity.profiles.sa_id_verified is
  'True when reviewer has matched the ID to an ID document.';

-- Helper for server-side validation if needed later (client already does
-- Luhn + DOB match; this documents the rule in SQL too).
create or replace function identity.sa_id_luhn_ok(id text)
returns boolean
language plpgsql immutable
as $$
declare
  odd_sum int := 0; even_sum int := 0; d int; doubled int; i int; total int; calc int;
begin
  if id is null or id !~ '^\d{13}$' then return false; end if;
  for i in 0..11 loop
    d := substr(id, i+1, 1)::int;
    if i % 2 = 0 then
      odd_sum := odd_sum + d;
    else
      doubled := d * 2;
      even_sum := even_sum + (doubled / 10)::int + (doubled % 10);
    end if;
  end loop;
  total := odd_sum + even_sum;
  calc := (10 - (total % 10)) % 10;
  return calc = substr(id, 13, 1)::int;
end $$;

grant execute on function identity.sa_id_luhn_ok(text) to authenticated, service_role;

-- 0011b: reviewer workflow and queue surface
-- When a reviewer verifies, mark the SA ID as verified; when they ask for
-- more info or reject, leave the flag as-is so the applicant can correct it.
-- The hash is never shown; only last-four is exposed to the desk.
drop view if exists identity.review_queue;

create view identity.review_queue
with (security_invoker = true) as
select
  a.user_id,
  p.legal_name,
  p.display_name,
  p.date_of_birth,
  p.sa_id_last_four,
  p.sa_id_verified,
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

-- Patch decide_review to also flip the SA ID verified flag when granting.
-- We replace the function body rather than adding a trigger, so the audit
-- row and the profile update stay in one transaction.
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

  -- New: mark SA ID as verified when the application is granted.
  if verified then
    update identity.profiles
       set sa_id_verified = true
     where user_id = subject;
  end if;

  insert into identity.review_events (user_id, from_status, to_status, actor, note)
  values (subject, prev, next, reviewer, note);

  perform set_config('synaptix.reviewing', 'off', true);
end $$;

revoke execute on function identity.decide_review(uuid, text, text) from public, anon;
grant  execute on function identity.decide_review(uuid, text, text) to authenticated;
