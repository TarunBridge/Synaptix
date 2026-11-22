-- ─────────────────────────────────────────────────────────────
-- 0017 - The health vault, from the database.
--
-- THE PROBLEM THIS FIXES
--   The vault screens read a local list in the app's store, and nothing ever
--   fetched health.lab_panels, health.breathing_recordings or
--   health.symptom_checkins. So anything written into those tables - by a lab
--   integration, or by the demo seed - existed only in Postgres and appeared
--   nowhere on the phone. A seeded patient account opened on an empty vault,
--   which is the opposite of what a demo needs.
--
--   Two claims in the documentation depended on this being fixed: that the
--   patient's results follow the account rather than the device, and that a
--   result is read from the health domain under row level security. Neither was
--   true while the client held the only copy.
--
-- WHY AN RPC RATHER THAN A TABLE READ
--   Same reason as 0016: a schema-qualified read only works when the schema is
--   listed under Project Settings -> API -> Exposed schemas. A SECURITY DEFINER
--   function in public works regardless, and it can return exactly the caller's
--   own rows without a policy having to be written for the client.
--
-- WHAT IT WILL NOT DO
--   It returns the caller's own records and nothing else - there is no p_user
--   argument. It refuses until app.onboarded() is true, matching every policy in
--   0013, so an account abandoned halfway through signup still reads nothing.
--   It does not write: results arrive from a laboratory, not from the patient's
--   phone.
--
-- RUN: SQL Editor -> paste ALL of it -> Run. Safe to run twice.
-- ─────────────────────────────────────────────────────────────

create or replace function public.my_health_vault(p_limit int default 50)
returns table (panels jsonb, breathing jsonb, symptoms jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  subj uuid;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  if not app.onboarded() then
    raise exception 'finish setting up your account first' using errcode = '42501';
  end if;

  select s.subject_id into subj from health.subjects s where s.user_id = uid;
  if subj is null then
    -- An account with no subject row yet is not an error: it simply has nothing.
    return query select '[]'::jsonb, '[]'::jsonb, '[]'::jsonb;
    return;
  end if;

  return query
    select
      coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', lp.id,
                 'name', lp.panel,
                 'collectedAt', lp.collected_at,
                 'payload', lp.payload)
               order by lp.collected_at desc)
        from (select * from health.lab_panels p
               where p.subject_id = subj
               order by p.collected_at desc
               limit greatest(1, least(coalesce(p_limit, 50), 200))) lp
      ), '[]'::jsonb),
      coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', br.id,
                 'recordedAt', br.recorded_at,
                 'payload', br.payload)
               order by br.recorded_at desc)
        from (select * from health.breathing_recordings b
               where b.subject_id = subj
               order by b.recorded_at desc
               limit greatest(1, least(coalesce(p_limit, 50), 200))) br
      ), '[]'::jsonb),
      coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', sc.id,
                 'recordedAt', sc.recorded_at,
                 'payload', sc.payload)
               order by sc.recorded_at desc)
        from (select * from health.symptom_checkins c
               where c.subject_id = subj
               order by c.recorded_at desc
               limit greatest(1, least(coalesce(p_limit, 50), 200))) sc
      ), '[]'::jsonb);
end $$;

revoke execute on function public.my_health_vault(int) from public, anon;
grant  execute on function public.my_health_vault(int) to authenticated;

notify pgrst, 'reload schema';
