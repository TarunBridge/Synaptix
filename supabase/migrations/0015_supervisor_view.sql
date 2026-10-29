-- ─────────────────────────────────────────────────────────────
-- 0015 - The doctor's supervisor view, and the coach notes that
--        travel back to the trainee.
--
-- THE PROBLEM THIS FIXES
--   Every medical role saw the same app. A DOCTOR signed up, chose Doctor,
--   was verified, and then trained in exactly the same three-and-a-half
--   screens as a first-year student. The role existed in the data and made
--   no difference to the product.
--
--   The RBAC matrix in src/lib/rbac.ts has granted DOCTOR and NURSE the
--   permission health:read:authorised_patients since the first release, and
--   nothing implemented it. That is worse than not granting it: a permission
--   nobody can exercise is a claim in a document, not a capability.
--
-- WHAT THIS ADDS
--   A verified doctor can:
--     1. see the recent training runs of the cohort (handles, drills,
--        scores and the five metrics - never a name, never an account id);
--     2. write ONE short coaching note against any one of those runs;
--     3. nothing else. No health data reaches this path at all.
--   A trainee can:
--     4. read the notes written about their own runs.
--
-- WHAT IT DELIBERATELY DOES NOT ADD
--   No access to health records. Not for a verified doctor, not for an
--   administrator, not through this function or any other. The training
--   domain still has no foreign key to health (0001), and the supervisor
--   projection below cannot be joined back to a person from the client:
--   it returns a handle and a session id, and handles are pseudonymous by
--   construction (0010).
--
-- WHY COACH NOTES ARE IN THE training SCHEMA
--   They are about a run. Putting them in identity would create a row that
--   joins a person to performance data outside the domain that exists to
--   keep that join impossible. author_training_id and session_id are both
--   training identifiers, so the note is unjoinable to identity.* from the
--   client as well.
--
-- RUN: SQL Editor -> paste ALL of it -> Run. Safe to run twice.
-- ─────────────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────────────
-- 1) The note table.
-- ─────────────────────────────────────────────────────────────
create table if not exists training.coach_notes (
  id                 uuid primary key default gen_random_uuid(),
  session_id         uuid not null references training.sessions(id) on delete cascade,
  author_training_id uuid not null references training.identities(training_id) on delete cascade,
  note               text not null check (char_length(note) between 4 and 400),
  created_at         timestamptz not null default now()
);

create index if not exists coach_notes_session on training.coach_notes (session_id, created_at desc);
create index if not exists coach_notes_author  on training.coach_notes (author_training_id, created_at desc);

alter table training.coach_notes enable row level security;

-- ─────────────────────────────────────────────────────────────
-- 2) The predicate: who counts as a supervisor.
--
--    Being a DOCTOR is not enough - an unverified claim is a claim. The
--    role must be DOCTOR AND the account must have survived review. That is
--    the same standard professionalFeaturesUnlocked() applies in the client,
--    so the button and the function agree.
--
--    SECURITY DEFINER because the caller has no right to read their own
--    assurance row from training.*, and because this is the one question the
--    training domain is allowed to ask identity: "may this account supervise?"
--    It reads no personal data, only two enum columns about the caller.
-- ─────────────────────────────────────────────────────────────
create or replace function training.is_supervisor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from identity.assurance a
    where a.user_id = auth.uid()
      and a.role = 'DOCTOR'
      and a.verification_status in ('PROFESSIONAL_VERIFIED', 'INSTITUTION_VERIFIED')
  );
$$;

revoke execute on function training.is_supervisor() from public, anon;
grant  execute on function training.is_supervisor() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3) Row policies. The RPCs below are SECURITY DEFINER and do the real
--    checking; these are the backstop if a policy is ever the only thing
--    standing between a client and the table.
--
--    Read: your own notes, and notes on your own runs.
--    Write: only as yourself, and only if you supervise. A supervisor may
--    not note their own run - there is nothing to say to yourself, and it
--    would let one account fill the table.
-- ─────────────────────────────────────────────────────────────
drop policy if exists coach_notes_select on training.coach_notes;
create policy coach_notes_select on training.coach_notes
  for select to authenticated
  using (
    author_training_id = app.my_training_id()
    or session_id in (
      select s.id from training.sessions s where s.training_id = app.my_training_id()
    )
  );

drop policy if exists coach_notes_insert on training.coach_notes;
create policy coach_notes_insert on training.coach_notes
  for insert to authenticated
  with check (
    author_training_id = app.my_training_id()
    and training.is_supervisor()
    and session_id not in (
      select s.id from training.sessions s where s.training_id = app.my_training_id()
    )
  );

-- No update and no delete policy at all. A note about someone's run is a
-- record; it is not edited after the fact and it is not withdrawn quietly.

-- ─────────────────────────────────────────────────────────────
-- 4) The supervisor's list.
--
--    Newest first, across the whole board, with no way to ask for a
--    particular person: there is no p_user, no p_handle, no p_cohort
--    argument to misuse. A supervisor sees the same list a supervisor sees.
--
--    Columns come out of the session payload, which the client wrote when
--    the run finished. Missing metrics read as 0 rather than raising, so a
--    row written by an older build or by the demo filler script still lists.
-- ─────────────────────────────────────────────────────────────
create or replace function public.supervisor_recent_runs(p_limit int default 30)
returns table (
  session_id     uuid,
  handle         text,
  exercise       text,
  difficulty     text,
  score          int,
  layers_cleared int,
  started_at     timestamptz,
  stability      int,
  accuracy       int,
  control        int,
  consistency    int,
  "precision"    int,
  tremor_hz      numeric,
  corrections    int,
  path_deviation numeric,
  note_count     bigint,
  is_you         boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  if not training.is_supervisor() then
    raise exception 'supervisor tools need a verified doctor account'
      using errcode = '42501';
  end if;

  return query
    select
      s.id,
      t.handle,
      coalesce(s.payload ->> 'exercise', 'unknown'),
      coalesce(s.payload ->> 'difficulty', 'Unknown'),
      coalesce((s.payload ->> 'score')::int, 0),
      coalesce((s.payload ->> 'layersCleared')::int, 0),
      s.started_at,
      coalesce((s.payload -> 'metrics' ->> 'stability')::int, 0),
      coalesce((s.payload -> 'metrics' ->> 'accuracy')::int, 0),
      coalesce((s.payload -> 'metrics' ->> 'control')::int, 0),
      coalesce((s.payload -> 'metrics' ->> 'consistency')::int, 0),
      coalesce((s.payload -> 'metrics' ->> 'precision')::int, 0),
      coalesce((s.payload -> 'metrics' ->> 'tremorHz')::numeric, 0),
      coalesce((s.payload -> 'metrics' ->> 'corrections')::int, 0),
      coalesce((s.payload -> 'metrics' ->> 'pathDeviation')::numeric, 0),
      (select count(*) from training.coach_notes cn where cn.session_id = s.id),
      (t.user_id = uid)
    from training.sessions s
    join training.identities t on t.training_id = s.training_id
    order by s.started_at desc
    limit greatest(1, least(coalesce(p_limit, 30), 100));
end $$;

revoke execute on function public.supervisor_recent_runs(int) from public, anon;
grant  execute on function public.supervisor_recent_runs(int) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 5) Writing a note.
--
--    Four checks, in this order, each of which must hold:
--      identity      a verified doctor
--      not your own  a supervisor does not coach their own run
--      length        4..400 characters, so an empty tap cannot be posted
--      rate          40 notes an hour, which is far more than a person
--                    writes and far less than a script wants to
--    Every note is written to the audit log against the author, because a
--    clinical supervisor commenting on a junior's performance is exactly the
--    kind of action that has to be attributable afterwards.
-- ─────────────────────────────────────────────────────────────
create or replace function public.supervisor_leave_note(p_session_id uuid, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid     uuid := auth.uid();
  mine    uuid;
  owner   uuid;
  trimmed text := btrim(coalesce(p_note, ''));
  out_id  uuid;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  if not training.is_supervisor() then
    raise exception 'supervisor tools need a verified doctor account'
      using errcode = '42501';
  end if;

  select t.training_id into mine from training.identities t where t.user_id = uid;
  if mine is null then
    raise exception 'no training identity on this account' using errcode = '42501';
  end if;

  select s.training_id into owner from training.sessions s where s.id = p_session_id;
  if owner is null then
    raise exception 'that run does not exist' using errcode = '22023';
  end if;
  if owner = mine then
    raise exception 'a supervisor cannot write a note on their own run'
      using errcode = '42501';
  end if;

  if char_length(trimmed) < 4 then
    raise exception 'a note needs at least a few words' using errcode = '22023';
  end if;
  if char_length(trimmed) > 400 then
    raise exception 'keep the note under 400 characters' using errcode = '22023';
  end if;

  if (
    select count(*) from training.coach_notes cn
    where cn.author_training_id = mine and cn.created_at > now() - interval '1 hour'
  ) >= 40 then
    raise exception 'too many notes in the last hour' using errcode = '54000';
  end if;

  insert into training.coach_notes (session_id, author_training_id, note)
  values (p_session_id, mine, trimmed)
  returning id into out_id;

  perform app.audit_record('COACH_NOTE_WRITTEN', 'SUCCESS', left(trimmed, 120));
  return out_id;
end $$;

revoke execute on function public.supervisor_leave_note(uuid, text) from public, anon;
grant  execute on function public.supervisor_leave_note(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6) The trainee's side: the notes written about my runs.
--
--    Including the author's handle, so "someone thinks your stability is
--    the weak link" carries the weight of a named supervisor while staying
--    pseudonymous on the board. No note id can be used to reach anything
--    else: the projection is text and a handle.
-- ─────────────────────────────────────────────────────────────
create or replace function public.my_coach_notes(p_limit int default 20)
returns table (
  note_id          uuid,
  note             text,
  author_handle    text,
  exercise         text,
  session_started  timestamptz,
  created_at       timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  return query
    select
      cn.id,
      cn.note,
      a.handle,
      coalesce(s.payload ->> 'exercise', 'unknown'),
      s.started_at,
      cn.created_at
    from training.coach_notes cn
    join training.sessions s   on s.id = cn.session_id
    join training.identities t on t.training_id = s.training_id
    join training.identities a on a.training_id = cn.author_training_id
    where t.user_id = uid
    order by cn.created_at desc
    limit greatest(1, least(coalesce(p_limit, 20), 100));
end $$;

revoke execute on function public.my_coach_notes(int) from public, anon;
grant  execute on function public.my_coach_notes(int) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 7) PostgREST needs to see the new table. 0001 set default privileges for
--    tables created later, but a schema cache reload makes it visible now
--    rather than after the next pause.
-- ─────────────────────────────────────────────────────────────
grant select, insert on training.coach_notes to authenticated;
grant all on training.coach_notes to service_role;

notify pgrst, 'reload schema';
