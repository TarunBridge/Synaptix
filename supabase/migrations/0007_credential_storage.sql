-- ─────────────────────────────────────────────────────────────
-- 0007 - Real credential storage, and the number the desk needs.
--
-- THREE GAPS THIS CLOSES
--
--   1. Uploaded documents never left the device. The client wrote a
--      fabricated pointer, private://credentials/<uuid>/<uuid>, into
--      credential_documents.storage_ref. No bucket existed, so the review
--      desk could see that "2 documents" had been attached but had
--      nothing to open. A reviewer was judging a form, not evidence.
--
--   2. registration_number was collected during onboarding and then
--      silently dropped - it was never written to identity.professional.
--      Besides depriving the desk of the one field it most needs to check,
--      this quietly disabled the duplicate-registration rule in 0006's
--      triage: the column was always null, so the check could never fire.
--
--   3. Nothing recorded who looked at a credential document. Viewing
--      someone's ID or registration certificate is a privileged act and
--      belongs in the audit trail.
--
-- WHAT THIS DOES NOT DO
--   It does not confirm that a registration number is real. That requires
--   a contracted lookup into the HPCSA / SANC registers or a university
--   enrolment API - a legal agreement, not code (open item 7). What the
--   desk gets here is the evidence and the number, so a human can check
--   them against the public registers manually.
--
-- RUN: SQL Editor -> paste ALL of it -> Run.
-- ─────────────────────────────────────────────────────────────

-- 1) A private bucket. Not public: no object is ever reachable by URL
--    alone, only through a short-lived signed URL issued to a reviewer.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'credentials', 'credentials', false, 10485760,
  array['image/jpeg','image/png','image/heic','image/webp','application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2) Object-level policies.
--
--    Path convention: credentials/<user_id>/<uuid>.<ext>
--    The first path segment is the owner, which is what the policies below
--    compare against. An applicant may write only under their own prefix
--    and may never read back - so a compromised account cannot exfiltrate
--    the ID document it uploaded, and cannot browse anyone else's.

drop policy if exists credentials_insert_own on storage.objects;
create policy credentials_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'credentials'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Owners may replace a document they just uploaded (wrong file, bad photo)
-- but only while the application has not yet been decided.
drop policy if exists credentials_update_own on storage.objects;
create policy credentials_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'credentials'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from identity.assurance a
      where a.user_id = auth.uid()
        and a.verification_status in ('UNVERIFIED','PENDING','INFO_REQUIRED')
    )
  );

drop policy if exists credentials_delete_own on storage.objects;
create policy credentials_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'credentials'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from identity.assurance a
      where a.user_id = auth.uid()
        and a.verification_status in ('UNVERIFIED','PENDING','INFO_REQUIRED')
    )
  );

-- Reviewers read. Deliberately the ONLY read policy on this bucket.
drop policy if exists credentials_select_admin on storage.objects;
create policy credentials_select_admin on storage.objects
  for select to authenticated
  using (bucket_id = 'credentials' and identity.is_admin());

-- 3) Applicants must be able to record the row that describes the object.
--    0001 gave credential_documents an insert policy already; this adds the
--    matching grant and lets an applicant withdraw a document pre-decision.
grant insert, select, delete on identity.credential_documents to authenticated;

drop policy if exists credentials_delete_own_row on identity.credential_documents;
create policy credentials_delete_own_row on identity.credential_documents
  for delete to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from identity.assurance a
      where a.user_id = auth.uid()
        and a.verification_status in ('UNVERIFIED','PENDING','INFO_REQUIRED')
    )
  );

-- 4) Let an applicant write their own professional claim, including the
--    registration number that was previously being thrown away.
--
--    SECURITY: the number is SELF-ASSERTED and carries no trust. It is a
--    string the desk can check against a public register. verified_at is
--    still not client-writable (0004), so nobody can claim to have been
--    verified on a date.
grant update on identity.professional to authenticated;

-- 5) Audited document access.
--
--    Returns the storage path for a document so the console can request a
--    signed URL, and writes an audit row naming the reviewer. A reviewer
--    who opens a document leaves a trace; that is the point.
create or replace function public.open_credential_rpc(document uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare d record;
begin
  if not identity.is_admin() then
    raise exception 'not a reviewer' using errcode = '42501';
  end if;

  select * into d from identity.credential_documents where document_id = document;
  if d is null then
    raise exception 'no such document' using errcode = 'P0002';
  end if;

  insert into audit.events (user_id, event, result, detail)
  values (auth.uid(), 'CREDENTIAL_VIEWED', 'SUCCESS',
          'document ' || document::text || ' of user ' || d.user_id::text);

  return jsonb_build_object(
    'path', d.storage_ref,
    'filename', d.filename,
    'mime', d.mime,
    'kind', d.kind
  );
end $$;

revoke execute on function public.open_credential_rpc(uuid) from public, anon;
grant  execute on function public.open_credential_rpc(uuid) to authenticated;

-- 6) The desk needs the document list per applicant.
create or replace function public.applicant_documents_rpc(subject uuid)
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

  select coalesce(jsonb_agg(jsonb_build_object(
           'documentId', document_id,
           'kind',       kind,
           'filename',   filename,
           'mime',       mime,
           'sizeBytes',  size_bytes,
           'uploadedAt', uploaded_at
         ) order by uploaded_at), '[]'::jsonb)
    into out
  from identity.credential_documents
  where user_id = subject;

  return out;
end $$;

revoke execute on function public.applicant_documents_rpc(uuid) from public, anon;
grant  execute on function public.applicant_documents_rpc(uuid) to authenticated;

-- 7) Surface the registration number to the desk.
--
--    NOTE: identity.professional.registration_number is masked from the
--    account holder's own view by design (0001). A reviewer needs it in
--    full to check it against a register, so it appears here and nowhere
--    else the client can reach.
-- Dropped and recreated rather than replaced: `create or replace view`
-- cannot insert a column in the middle of the existing column list, and
-- fails with "cannot change name of view column".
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
where a.user_type = 'MEDICAL';

grant select on identity.review_queue to authenticated;
