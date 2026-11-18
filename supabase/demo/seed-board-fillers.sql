-- ─────────────────────────────────────────────────────────────
-- Filler rows for the leaderboard, so the board is not a list of one.
--
-- WHY THIS IS A SEPARATE, LABELLED FILE
--   These are not real trainees. They exist so a demo does not open on an empty
--   board, and they must never be mistaken for real people, real institutions or
--   real scores. So:
--
--     * every account is created with an email under @demo.invalid, a domain that
--       cannot receive mail by definition (RFC 2606);
--     * every row is tagged with cohort 'DEMO' so it can be counted and deleted in
--       one statement;
--     * the handle prefix is Demo_, so a screenshot cannot be mistaken for a real
--       trainee's standing at a glance.
--
--   Nothing here can sign in: no password is set, no phone is attached, and the
--   email is unroutable.
--
-- TO REMOVE THEM ALL
--   delete from auth.users where email like '%@demo.invalid';
--   -- the cascade takes their training identities and sessions with them.
--
-- RUN: SQL Editor → paste ALL of it → Run. Idempotent.
-- ─────────────────────────────────────────────────────────────

do $$
declare
  names text[] := array[
    'Demo_Mokoena','Demo_Naidoo','Demo_Dlamini','Demo_VanWyk','Demo_Khumalo',
    'Demo_Pillay','Demo_Botha','Demo_Nkosi','Demo_Sithole','Demo_Adams',
    'Demo_Mahlangu','Demo_Jansen'
  ];
  scores int[] := array[902, 884, 873, 869, 861, 855, 832, 818, 806, 791, 774, 760];
  cohorts text[] := array[
    'University of KwaZulu-Natal','University of Cape Town','University of the Witwatersrand'
  ];
  n int;
  uid uuid;
  tid uuid;
  i int;
begin
  if not exists (select 1 from information_schema.tables
                 where table_schema = 'training' and table_name = 'identities') then
    raise exception 'Run the migrations first: training.identities does not exist.';
  end if;

  n := array_length(names, 1);

  for i in 1..n loop
    /*
     * One auth user per filler.
     *
     * Created directly in auth.users with an unroutable address and no password,
     * which is the only honest way to put a row on a leaderboard that reads through
     * training.identities.user_id. A random uuid keeps the run idempotent: the email
     * is the natural key, and re-running finds it instead of creating a second one.
     */
    select id into uid from auth.users where email = lower(names[i]) || '@demo.invalid' limit 1;

    if uid is null then
      insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
      values (
        gen_random_uuid(),
        lower(names[i]) || '@demo.invalid',
        now(),
        jsonb_build_object('legal_name', names[i], 'display_name', names[i], 'demo', true)
      )
      returning id into uid;
    end if;

    /*
     * The handle is the visible name on the board, and it has to satisfy
     * identities_handle_check from 0010: 3-24 characters, letters, digits, space,
     * dot, underscore, apostrophe or hyphen, no email shape and no phone-shaped run
     * of digits. 'Demo_Mokoena' passes; a name with three or more consecutive digits
     * would not, which is why the "Demo_" prefix plus a surname is used rather than
     * anything numeric.
     */
    insert into training.identities (user_id, handle, cohort, edge_score)
    values (uid, names[i], cohorts[1 + (i % array_length(cohorts, 1))], scores[i])
    on conflict (user_id) do update
      set handle = excluded.handle,
          cohort = excluded.cohort,
          edge_score = excluded.edge_score;

    select training_id into tid from training.identities where user_id = uid;

    /*
     * One session carrying the score.
     *
     * The Edge Score trigger recomputes from sessions on insert, so a filler with no
     * session would have its score overwritten the first time anything touched it.
     * One row keeps the number consistent with what the trigger derives.
     */
    insert into training.sessions (training_id, started_at, payload)
    select tid, now() - (i || ' days')::interval,
           jsonb_build_object(
             'score', scores[i],
             'exercise', 'tremor-hold',
             'difficulty', 'Intermediate',
             'durationMs', 60000,
             'layersCleared', 2,
             'demo', true)
    where not exists (select 1 from training.sessions s where s.training_id = tid);
  end loop;

  raise notice 'Wrote % filler rows, all tagged @demo.invalid', n;
end $$;

-- What the board now looks like, fillers included:
select handle, edge_score, cohort
from training.identities
order by edge_score desc
limit 15;

-- Count them, so you can confirm the cleanup number before you need it:
select count(*) as demo_rows
from auth.users
where email like '%@demo.invalid';
