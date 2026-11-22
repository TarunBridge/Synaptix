-- ─────────────────────────────────────────────────────────────
-- 0016 - A stopped run still counts, and the trainee can read their own
--        runs without the training schema being exposed.
--
-- TWO PROBLEMS THIS FIXES
--
--   1) "End" threw the run away.
--      The active drill screen has a Stop button that called onAbort, which
--      navigated away and recorded nothing at all: no session, no score, no
--      trace. "Finish early" did submit, but the rule below refused anything
--      under twenty seconds, and the client swallowed the refusal silently -
--      so both buttons ended with the same result on the leaderboard: nothing.
--
--      The twenty second floor exists to stop a script posting a fake run, and
--      it stays for a run that claims to be complete. A run the trainee stopped
--      on purpose is a different thing: it is declared, it carries whatever
--      telemetry happened, and it should be recorded as what it was. So:
--
--        a complete run    20 seconds minimum, as before
--        a stopped run      3 seconds minimum, and it must say so
--
--      Three seconds rather than zero because a run with no samples has nothing
--      to score, and a double tap should not create a row.
--
--   2) The trainee could not read their own runs.
--      The client read training.sessions directly, which only works if the
--      training schema is listed under Project Settings -> API -> Exposed
--      schemas. When it is not, the read fails - and the client's own handler
--      treated that failure as "this account has no training history", so the
--      Train tab showed an Edge Score of 0 while the leaderboard, which goes
--      through a public RPC, showed the real number. That is the exact symptom
--      reported: score on the board, nothing on the tab.
--
--      This adds public.my_training_runs(), the same pattern as leaderboard_rpc:
--      SECURITY DEFINER, so it does not need a policy, and in the public schema,
--      so it does not need an exposure setting. It returns the caller's own runs
--      and nothing else - there is no p_user argument to misuse.
--
-- RUN: SQL Editor -> paste ALL of it -> Run. Safe to run twice.
-- ─────────────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────────────
-- 1) The trainee's own runs, through the public schema.
-- ─────────────────────────────────────────────────────────────
create or replace function public.my_training_runs(p_limit int default 20)
returns table (
  id             uuid,
  started_at     timestamptz,
  exercise       text,
  difficulty     text,
  score          int,
  duration_ms    int,
  layers_cleared int,
  ended_early    boolean,
  metrics        jsonb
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
      s.id,
      s.started_at,
      coalesce(s.payload ->> 'exercise', 'tremor-hold'),
      coalesce(s.payload ->> 'difficulty', 'Beginner'),
      coalesce((s.payload ->> 'score')::int, 0),
      coalesce((s.payload ->> 'durationMs')::int, 0),
      coalesce((s.payload ->> 'layersCleared')::int, 0),
      coalesce((s.payload ->> 'endedEarly')::boolean, false),
      coalesce(s.payload -> 'metrics', '{}'::jsonb)
    from training.sessions s
    join training.identities t on t.training_id = s.training_id
    where t.user_id = uid
    order by s.started_at desc
    limit greatest(1, least(coalesce(p_limit, 20), 100));
end $$;

revoke execute on function public.my_training_runs(int) from public, anon;
grant  execute on function public.my_training_runs(int) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 2) Submitting a session, with the stopped-run exemption.
--
--    Everything else is 0010's rule set, unchanged: the score must be a number
--    in 0..1000, the payload must be an object, and twenty sessions an hour is
--    the ceiling. The only difference is the duration test, which now has two
--    branches and reads the declared flag rather than inferring.
--
--    A stopped run is tagged in the payload, so the supervisor view and the
--    coaching note can tell "gave up at 40 per cent" from "completed at 40 per
--    cent". The Edge Score mean includes it, because it did happen.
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
declare v_duration numeric;
declare v_stopped  boolean;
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

  if jsonb_typeof(p_payload) <> 'object' then
    raise exception 'session payload must be an object' using errcode = '22023';
  end if;

  if p_payload ? 'score' then
    if jsonb_typeof(p_payload -> 'score') <> 'number'
       or (p_payload ->> 'score')::numeric < 0
       or (p_payload ->> 'score')::numeric > 1000 then
      raise exception 'score must be a number between 0 and 1000'
        using errcode = '22003';
    end if;
  end if;

  v_duration := coalesce((p_payload ->> 'durationMs')::numeric, 20000);
  v_stopped  := coalesce((p_payload ->> 'endedEarly')::boolean, false);

  if v_duration < 3000 then
    raise exception 'a run under three seconds has nothing to score yet'
      using errcode = '22023';
  end if;

  -- A run that claims to be complete has to look like one. A stopped run is
  -- held to the shorter floor above.
  if not v_stopped and v_duration < 20000 then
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

notify pgrst, 'reload schema';
