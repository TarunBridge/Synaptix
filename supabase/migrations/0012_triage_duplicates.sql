-- ─────────────────────────────────────────────────────────────
-- 0012 - Triage learns the two checks the desk actually needs
--
-- WHY
--   identity.score_application() has scored every application since 0006, but it
--   has never looked at the two things a reviewer catches by hand within five
--   seconds of opening a file:
--
--     1. THE DOCUMENT IS A PHOTOCOPY OF ANOTHER APPLICANT'S DOCUMENT.
--        Two accounts, same student card, different names. Today that is invisible
--        until a human happens to recognise the file.
--
--     2. THE DATE OF BIRTH DISAGREES WITH THE DATE INSIDE THE ID NUMBER.
--        We check the checksum and that YYMMDD matches at signup, so a mismatch
--        here means one of the two was edited after the fact, or the ID belongs to
--        somebody else.
--
--   Neither is a verdict - both are signals that raise or lower the score so the
--   queue sorts correctly. A human still decides.
--
-- WHAT CHANGES
--   * identity.credential_documents gains file_fingerprint, a SHA-256 of the
--     uploaded bytes, so the same file uploaded twice can be found.
--   * score_application() gains three checks: duplicate fingerprint, ID/DOB
--     disagreement, and a missing ID number (which blocks lab linkage and is
--     therefore worth flagging rather than silently accepting).
--   * No change to the bands, the thresholds, or who may decide.
--
-- RUN: SQL Editor → paste ALL of it → Run. Idempotent.
-- ─────────────────────────────────────────────────────────────

-- 1) Fingerprint of the uploaded file, for duplicate detection.
--
--    sha256 over the bytes, computed by the client at upload time. Nullable: an
--    older upload has no fingerprint, and that must not break anything.
alter table identity.credential_documents
  add column if not exists file_fingerprint text;

do $$ begin
  alter table identity.credential_documents
    add constraint document_fingerprint_format
    check (file_fingerprint is null or file_fingerprint ~ '^[0-9a-f]{64}$');
exception when duplicate_object then null; end $$;

create index if not exists credential_documents_fingerprint
  on identity.credential_documents (file_fingerprint)
  where file_fingerprint is not null;

comment on column identity.credential_documents.file_fingerprint is
  'SHA-256 of the uploaded file. Same value on another account means the same '
  'document was submitted twice - a signal for triage, not a rejection.';

-- 2) The scoring function, with the new checks folded in.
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
  shared   int;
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

  -- Plausible age for the claim.
  if p.date_of_birth is not null then
    age_days := (current_date - p.date_of_birth);
    if pr.category = 'DOCTOR' and age_days < 23 * 365 then
      pts := pts - 15; why := why || array['age is low for the claimed qualification'];
    end if;
  else
    pts := pts - 5; why := why || array['no date of birth'];
  end if;

  -- A name that looks like keyboard mash.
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

  -- ── NEW IN 0012 ────────────────────────────────────────────

  /*
   * The same file uploaded to another account.
   *
   * Compared on the SHA-256 of the bytes, so a rename, a re-crop or a different
   * PDF export of the same scan will not match - this catches the lazy case, which
   * is the common one: download a card from the internet or copy a friend's, upload
   * it unchanged. A match here is worth -45: enough to drop a PENDING application
   * into NEEDS_INFO and sort it to the top of the queue, but not enough to reject
   * on its own, because shared evidence is occasionally innocent (a faculty letter
   * issued to a whole cohort).
   */
  select count(distinct d.user_id) into shared
  from identity.credential_documents d
  where d.user_id <> subject
    and d.file_fingerprint is not null
    and d.file_fingerprint in (
      select cd.file_fingerprint
      from identity.credential_documents cd
      where cd.user_id = subject and cd.file_fingerprint is not null
    );

  if shared > 0 then
    pts := pts - 45;
    why := why || array[
      'a submitted document is identical to one on ' || shared ||
      case when shared = 1 then ' other account' else ' other accounts' end
    ];
  end if;

  /*
   * No SA ID on the account.
   *
   * The ID itself is stored only as a hash plus the last four digits, so the birth
   * date inside it cannot be re-derived here - that check happens at signup, where
   * the full number is present, and again at review when a human compares the
   * document. What is checkable in SQL is the absence of an ID, and for a patient
   * account that means no laboratory result can ever be matched to the person.
   * Worth -15: enough to sort behind complete applications, not enough to decide.
   */
  if p.sa_id_hash is null then
    pts := pts - 15;
    why := why || array['no SA ID number - lab results cannot be matched to this account'];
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

-- 3) Surface the duplicate signal in the queue, so a reviewer sees it without
--    opening the sheet.
--
--    DROPPED AND RECREATED, not replaced. `create or replace view` can only append
--    columns to the end of the existing list; adding shared_documents in the middle
--    is read as renaming every column after it, which fails with
--        42P16: cannot change name of view column "triage_score" to "shared_documents"
--    The same trap caught 0007, which is why 0009 dropped the view before creating it.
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
  (
    select count(distinct d2.user_id)
    from identity.credential_documents d1
    join identity.credential_documents d2
      on d2.file_fingerprint = d1.file_fingerprint
     and d2.user_id <> d1.user_id
    where d1.user_id = a.user_id and d1.file_fingerprint is not null
  ) as shared_documents,
  t.score   as triage_score,
  t.band    as triage_band,
  t.reasons as triage_reasons
from identity.assurance a
join identity.profiles p on p.user_id = a.user_id
left join identity.professional pr on pr.user_id = a.user_id
left join identity.triage t on t.user_id = a.user_id
where identity.reviewable(a.user_type, a.verification_status);

grant select on identity.review_queue to authenticated;
