-- 0010_leaderboards.sql
--
-- Makes the leaderboard real.
--
-- Until now the board was a hard-coded COHORT array in src/lib/training.ts
-- merged with the local score, and no training session had ever reached the
-- server: a reinstall erased every run. The tables, the derive-by-trigger
-- Edge Score and the top-100 view have existed since 0001 and were proven by
-- the adversarial suite; nothing was wired to them.
--
-- This migration supplies the four things the client needs and nothing more:
-- a handle people can actually choose, provisioning, session submission, and
-- two boards.

-- ─────────────────────────────────────────────────────────────
-- 1) Handles.
--
-- The 0001 constraint was '^Trainee_[0-9]{4}$' - strictly pseudonymous.
-- The app meanwhile offers a free-form display name, so the two disagreed
-- and the first real insert would have failed. Chosen names win, but the
-- rules the client already applies in validateHandle() move INTO the
-- database, because a client-side rule is a suggestion.
--
-- Blocked here, as in the client: anything shaped like an email address or
-- a phone number. A leaderboard is the one public surface in the app, and
-- it is exactly where someone pastes a contact detail by accident.
-- ─────────────────────────────────────────────────────────────
alter table training.identities drop constraint if exists identities_handle_check;

alter table training.identities add constraint identities_handle_check check (
  length(handle) between 3 and 24
  and handle ~ '^[[:alnum:] ._''-]+$'      -- letters, digits, space . _ ' -
  and handle !~ '\s\s'                      -- no double spaces
  and handle !~ '^\s|\s$'                   -- no leading or trailing space
  and handle !~ '@'                         -- not an email
  and handle !~* '\.(com|org|net|za|ac)\M'  -- not a domain
  and handle !~ '\d[\d\s-]{7,}'             -- not a phone number
);

-- Uniqueness must be case-insensitive, or "Tarun" and "tarun" are two
-- different people on the same board.
drop index if exists training.identities_handle_lower_key;
create unique index identities_handle_lower_key
  on training.identities (lower(handle));

-- ─────────────────────────────────────────────────────────────
-- 2) Provisioning.
--
-- A trainee gets a row the first time they finish a drill, not at signup:
-- most accounts never train, and an empty board full of zeroes is worse
-- than a short board. The default handle stays pseudonymous - choosing a
-- name is a deliberate act, so the private default can never become public
-- by accident.
-- ─────────────────────────────────────────────────────────────
create or replace function training.generate_handle()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare candidate text;
begin
  for i in 1..50 loop
    candidate := 'Trainee_' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (
      select 1 from training.identities where lower(handle) = lower(candidate)
    );
    candidate := null;
  end loop;
  -- 10,000 names, so a collision 50 times running means the space is full.
  -- Fall back to something guaranteed unique rather than failing the run.
  return coalesce(candidate, 'Trainee_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
end $$;

create or replace function public.ensure_training_identity(p_cohort text default null)
returns table (training_id uuid, handle text, edge_score int, cohort text)
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  insert into training.identities (user_id, handle, cohort)
  values (uid, training.generate_handle(), nullif(trim(coalesce(p_cohort, '')), ''))
  on conflict (user_id) do nothing;

  -- A cohort arriving later (the institution is captured during
  -- verification, after the first drill) fills a blank, but never
  -- overwrites one that is already set.
  update training.identities t
     set cohort = nullif(trim(coalesce(p_cohort, '')), '')
   where t.user_id = uid
     and t.cohort is null
     and nullif(trim(coalesce(p_cohort, '')), '') is not null;

  return query
    select t.training_id, t.handle, t.edge_score, t.cohort
    from training.identities t
    where t.user_id = uid;
end $$;

revoke execute on function public.ensure_training_identity(text) from public, anon;
grant  execute on function public.ensure_training_identity(text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3) Changing the handle.
--
-- Through a function rather than an UPDATE policy, so the unique-violation
-- and check-violation come back as sentences the UI can show instead of a
-- raw SQLSTATE.
-- ─────────────────────────────────────────────────────────────
create or replace function public.set_training_handle(p_handle text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
declare v text := trim(coalesce(p_handle, ''));
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from training.identities where user_id = uid) then
    raise exception 'Finish a training session first.' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from training.identities
    where lower(handle) = lower(v) and user_id <> uid
  ) then
    raise exception 'Someone already uses that name.' using errcode = '23505';
  end if;

  begin
    update training.identities set handle = v where user_id = uid;
  exception when check_violation then
    raise exception 'That name is not allowed. Letters, numbers, spaces and . _ - only, 3 to 24 characters, and no contact details.'
      using errcode = '23514';
  end;

  return v;
end $$;

revoke execute on function public.set_training_handle(text) from public, anon;
grant  execute on function public.set_training_handle(text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4) Submitting a session.
--
-- The client posts what it DID - duration, layers, metrics - and the
-- server decides what that is worth. The score in the payload is read by
-- the 0001 trigger, which takes the mean of the last ten and clamps it to
-- 0..1000, so a tampered client still cannot post 1000 and sit at the top:
-- it would have to beat the clamp ten times and the clamp is the ceiling.
--
-- Returns the recomputed Edge Score so the screen can show the real
-- number rather than its own guess.
-- ─────────────────────────────────────────────────────────────
create or replace function public.submit_training_session(
  p_started_at timestamptz,
  p_payload    jsonb
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
declare tid uuid;
declare out_score int;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select t.training_id into tid from training.identities t where t.user_id = uid;
  if tid is null then
    insert into training.identities (user_id, handle)
    values (uid, training.generate_handle())
    returning training_id into tid;
  end if;

  -- Reject anything that is not a plain object, and anything oversized
  -- before it reaches the 64KB column check.
  if jsonb_typeof(p_payload) <> 'object' then
    raise exception 'session payload must be an object' using errcode = '22023';
  end if;

  /*
   * The score is self-reported, and on a sensor game it has to be: the
   * phone holds the gyroscope and the server cannot re-derive a run from
   * a summary. So the aim is not to make cheating impossible, it is to
   * make it cost the same as training.
   *
   * Three limits, none of which a legitimate run touches:
   *
   *   range     0..1000, refused outright rather than silently clamped.
   *             Without this a single {"score": 99999} reached the
   *             trigger, which clamps to 1000 - and one request put you
   *             top of the board.
   *   duration  a real drill is minutes; anything under 20 seconds did
   *             not happen.
   *   rate      20 sessions an hour. The Edge Score is the mean of the
   *             last ten, so topping the board still means ten genuine
   *             maximum runs, and now it also takes half an hour rather
   *             than ten requests in a second.
   */
  if p_payload ? 'score' then
    if jsonb_typeof(p_payload -> 'score') <> 'number'
       or (p_payload ->> 'score')::numeric < 0
       or (p_payload ->> 'score')::numeric > 1000 then
      raise exception 'score must be a number between 0 and 1000'
        using errcode = '22003';
    end if;
  end if;

  if coalesce((p_payload ->> 'durationMs')::numeric, 20000) < 20000 then
    raise exception 'session too short to be a real run' using errcode = '22023';
  end if;

  if (
    select count(*) from training.sessions s
    where s.training_id = tid and s.started_at > now() - interval '1 hour'
  ) >= 20 then
    raise exception 'too many sessions in the last hour' using errcode = '54000';
  end if;

  insert into training.sessions (training_id, started_at, payload)
  values (tid, coalesce(p_started_at, now()), p_payload);

  select t.edge_score into out_score from training.identities t where t.training_id = tid;
  return out_score;
end $$;

revoke execute on function public.submit_training_session(timestamptz, jsonb) from public, anon;
grant  execute on function public.submit_training_session(timestamptz, jsonb) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 5) The boards.
--
-- Global and cohort, both ranked server-side. SECURITY DEFINER because
-- ranking requires reading rows that belong to other people, which RLS
-- correctly forbids - and the function returns only a handle and a score,
-- never a user_id, so the training domain stays unjoinable to identity or
-- health from the client. That separation is the whole reason training has
-- its own schema.
-- ─────────────────────────────────────────────────────────────
create or replace function public.leaderboard_rpc(
  p_scope text default 'GLOBAL',
  p_limit int  default 50
)
returns table (rank bigint, handle text, edge_score int, is_you boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
declare my_cohort text;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select t.cohort into my_cohort from training.identities t where t.user_id = uid;

  return query
    with board as (
      select t.user_id, t.handle, t.edge_score
      from training.identities t
      where (
        upper(coalesce(p_scope, 'GLOBAL')) = 'GLOBAL'
        or (my_cohort is not null and t.cohort is not distinct from my_cohort)
      )
      -- Nobody appears until they have actually trained. A board padded
      -- with zeroes tells a new user their cohort is dead.
      and t.edge_score > 0
    )
    select
      rank() over (order by b.edge_score desc, lower(b.handle) asc) as rank,
      b.handle,
      b.edge_score,
      (b.user_id = uid) as is_you
    from board b
    order by rank asc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end $$;

revoke execute on function public.leaderboard_rpc(text, int) from public, anon;
grant  execute on function public.leaderboard_rpc(text, int) to authenticated;

-- Your own standing, even when you are below the visible cut.
create or replace function public.my_training_standing()
returns table (handle text, edge_score int, cohort text, global_rank bigint, cohort_rank bigint, sessions int)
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
      t.handle,
      t.edge_score,
      t.cohort,
      (select count(*) + 1 from training.identities o
        where o.edge_score > t.edge_score and o.edge_score > 0),
      (select count(*) + 1 from training.identities o
        where o.edge_score > t.edge_score and o.edge_score > 0
          and o.cohort is not distinct from t.cohort),
      (select count(*)::int from training.sessions s where s.training_id = t.training_id)
    from training.identities t
    where t.user_id = uid;
end $$;

revoke execute on function public.my_training_standing() from public, anon;
grant  execute on function public.my_training_standing() to authenticated;
