-- ─────────────────────────────────────────────────────────────
-- Seed the three demo accounts: patient, medical, doctor.
--
-- ONLY THESE THREE ADDRESSES ARE TOUCHED.
--   You name them below. Any other account - including one you sign up later to
--   prove the point on stage - is never read, never written, and stays empty.
--   That is deliberate: the client holds no seed data of its own, so a new
--   account has an empty vault and an empty board until somebody puts something
--   in it, and this script does not change that.
--
--   An earlier version found the accounts by the role chosen at signup. That
--   looked convenient and was a trap: a new account with the same role could be
--   picked up by a later run, and the one thing this demo has to prove is that a
--   new account is blank. Addresses are explicit for that reason.
--
-- THE REVIEWER IS NOT IN THIS FILE.
--   The review desk account is already made, by 02-make-admin.sql (desk
--   membership plus the SYNAPTIX_ADMIN role plus a finished profile). This file
--   does not touch it.
--
-- WHAT IT WRITES
--   patient   three lab panels over three months - the last is an iron study
--             with a low ferritin, so the vault has a result worth discussing -
--             three breathing recordings, one symptom check-in
--   medical   verified as an institution enrolment, plus ten training runs
--             climbing from about 620 to 880. This is what puts a real row on
--             the leaderboard and gives the Scores screen a breakdown instead
--             of zeroes.
--   doctor    role DOCTOR, practice details, six runs, and LEFT PENDING on
--             purpose - so the review desk has a live application to approve.
--             Approving it is what unlocks the supervisor card.
--
--   Leave a line blank to skip that account. Blank is not an error.
--
-- SAFE TO RUN TWICE
--   Every insert is keyed on something stable, so a second run updates rather
--   than duplicates. Re-running also puts the doctor back to PENDING, which is
--   what you want before a second demo.
--
-- RUN: SQL Editor -> paste ALL of it -> Run.
-- ─────────────────────────────────────────────────────────────

-- ┌───────────────────────────────────────────────────────────┐
-- │  THE ONLY THREE LINES TO EDIT                              │
-- └───────────────────────────────────────────────────────────┘
select set_config('demo.patient_email', 'patient@example.com', false);
select set_config('demo.medical_email', 'medical@example.com', false);
select set_config('demo.doctor_email',  'doctor@example.com',  false);


-- ─────────────────────────────────────────────────────────────
-- PART 1 - find the three accounts, then write everything that does not
--          change a verification decision.
-- ─────────────────────────────────────────────────────────────
do $$
declare
  patient_email text := nullif(btrim(coalesce(current_setting('demo.patient_email', true), '')), '');
  medical_email text := nullif(btrim(coalesce(current_setting('demo.medical_email', true), '')), '');
  doctor_email  text := nullif(btrim(coalesce(current_setting('demo.doctor_email',  true), '')), '');

  pid uuid; mid uuid; did uuid;
  subj uuid;
  i int;
  base timestamptz;
  missing text[] := array[]::text[];
begin
  if not exists (select 1 from information_schema.tables
                 where table_schema = 'training' and table_name = 'identities') then
    raise exception 'Run the migrations first (0001 onwards): training.identities does not exist.';
  end if;

  if coalesce(patient_email, '') = '' and coalesce(medical_email, '') = '' and coalesce(doctor_email, '') = '' then
    raise exception 'Put the three email addresses in the set_config lines at the top of this file, then run it again.';
  end if;

  -- ── Resolve. Exact address, nothing inferred. ───────────────────────────
  if patient_email is not null then
    select id into pid from auth.users where lower(email) = lower(patient_email) limit 1;
    if pid is null then missing := missing || format('patient (%s)', patient_email); end if;
  end if;

  if medical_email is not null then
    select id into mid from auth.users where lower(email) = lower(medical_email) limit 1;
    if mid is null then missing := missing || format('medical (%s)', medical_email); end if;
  end if;

  if doctor_email is not null then
    select id into did from auth.users where lower(email) = lower(doctor_email) limit 1;
    if did is null then missing := missing || format('doctor (%s)', doctor_email); end if;
  end if;

  if array_length(missing, 1) > 0 then
    raise exception 'No account exists for: %. Create them in the app first, or correct the address at the top of this file. Nothing was written.',
      array_to_string(missing, ', ');
  end if;

  raise notice 'patient = %', coalesce(patient_email, '(skipped)');
  raise notice 'medical = %', coalesce(medical_email, '(skipped)');
  raise notice 'doctor  = %', coalesce(doctor_email, '(skipped)');

  -- Handed to part 2, which runs under a different role.
  perform set_config('demo.patient_uid', coalesce(pid::text, ''), false);
  perform set_config('demo.medical_uid', coalesce(mid::text, ''), false);
  perform set_config('demo.doctor_uid',  coalesce(did::text, ''), false);

  -- ── PATIENT: laboratory results, breathing, one symptom check-in ────────
  if pid is not null then
    insert into health.subjects (user_id) values (pid)
    on conflict (user_id) do nothing;
    select subject_id into subj from health.subjects where user_id = pid;

    /*
     * Three panels over three months, so the trend chart has something to draw
     * and the iron study at the end gives the vault a result worth discussing
     * rather than all-normal filler.
     *
     * Dates are truncated to the day and the insert skips a panel that already
     * exists on the same date, so a second run updates rather than duplicates.
     */
    /*
     * Four panels over three months, deliberately MIXED.
     *
     * A vault where every value sits inside its reference range is a poor demo:
     * it shows a screen, not a product. This one has a normal baseline, then a
     * panel with three results below range, then a second with three more, then
     * a vitamin D and lipids panel - so the trend chart has something to draw,
     * the "worth discussing" count is never zero, and the plain-language view has
     * both a reassuring sentence and a cautious one to show.
     *
     * Reference ranges are the ones a South African laboratory prints, and the
     * app decides what is flagged by comparing the value to them - nothing is
     * marked here. That is the point: the flag is derived, not asserted.
     *
     * Dates are truncated to the day and the insert skips a panel already
     * present on that date, so a second run updates rather than duplicates.
     */
    insert into health.lab_panels (subject_id, panel, collected_at, payload)
    select subj, v.panel, v.at, v.payload
    from (values
      -- 12 weeks ago: a normal baseline, so the later panels have something to move from.
      ('Full blood count',  date_trunc('day', now()) - interval '84 days', jsonb_build_object(
        'analytes', jsonb_build_array(
          jsonb_build_object('name','Haemoglobin','value',13.9,'unit','g/dL','refLow',12.0,'refHigh',16.0),
          jsonb_build_object('name','White cell count','value',6.4,'unit','x10^9/L','refLow',4.0,'refHigh',11.0),
          jsonb_build_object('name','Platelets','value',241,'unit','x10^9/L','refLow',150,'refHigh',400),
          jsonb_build_object('name','MCV','value',88,'unit','fL','refLow',80,'refHigh',100)
        ))),
      -- 6 weeks ago: haemoglobin and MCV below range, platelets slightly above.
      ('Full blood count',  date_trunc('day', now()) - interval '42 days', jsonb_build_object(
        'analytes', jsonb_build_array(
          jsonb_build_object('name','Haemoglobin','value',11.7,'unit','g/dL','refLow',12.0,'refHigh',16.0),
          jsonb_build_object('name','White cell count','value',6.1,'unit','x10^9/L','refLow',4.0,'refHigh',11.0),
          jsonb_build_object('name','Platelets','value',412,'unit','x10^9/L','refLow',150,'refHigh',400),
          jsonb_build_object('name','MCV','value',76,'unit','fL','refLow',80,'refHigh',100)
        ))),
      -- 9 days ago: iron deficiency picture. Ferritin, serum iron and saturation all low.
      ('Iron studies',      date_trunc('day', now()) - interval '9 days',  jsonb_build_object(
        'analytes', jsonb_build_array(
          jsonb_build_object('name','Ferritin','value',11,'unit','ng/mL','refLow',15,'refHigh',150),
          jsonb_build_object('name','Serum iron','value',9.2,'unit','umol/L','refLow',10,'refHigh',30),
          jsonb_build_object('name','Transferrin saturation','value',17,'unit','%','refLow',20,'refHigh',50),
          jsonb_build_object('name','Haemoglobin','value',12.6,'unit','g/dL','refLow',12.0,'refHigh',16.0)
        ))),
      -- 2 days ago, the most recent: vitamin D low, LDL and total cholesterol high,
      -- HDL normal. A different shape of result from the anaemia above, which is
      -- useful when somebody asks whether the app only knows one pattern.
      ('Vitamin D and lipids', date_trunc('day', now()) - interval '2 days', jsonb_build_object(
        'analytes', jsonb_build_array(
          jsonb_build_object('name','Vitamin D','value',22,'unit','ng/mL','refLow',30,'refHigh',100),
          jsonb_build_object('name','LDL cholesterol','value',3.9,'unit','mmol/L','refLow',0,'refHigh',3.0),
          jsonb_build_object('name','HDL cholesterol','value',1.4,'unit','mmol/L','refLow',1.0,'refHigh',2.2),
          jsonb_build_object('name','Total cholesterol','value',5.6,'unit','mmol/L','refLow',0,'refHigh',5.0)
        )))
    ) as v(panel, at, payload)
    where not exists (
      select 1 from health.lab_panels lp
      where lp.subject_id = subj and lp.panel = v.panel and lp.collected_at = v.at
    );

    insert into health.breathing_recordings (subject_id, recorded_at, payload)
    select subj, v.at, v.payload
    from (values
      (date_trunc('day', now()) - interval '18 days', jsonb_build_object('breathsPerMin', 15, 'durationSec', 60, 'regularity', 0.91, 'pattern','typical')),
      (date_trunc('day', now()) - interval '11 days', jsonb_build_object('breathsPerMin', 19, 'durationSec', 60, 'regularity', 0.66, 'pattern','slightly irregular')),
      (date_trunc('day', now()) - interval '3 days',  jsonb_build_object('breathsPerMin', 14, 'durationSec', 60, 'regularity', 0.88, 'pattern','typical'))
    ) as v(at, payload)
    where not exists (
      select 1 from health.breathing_recordings br
      where br.subject_id = subj and br.recorded_at = v.at
    );

    /* Two check-ins, so Previous analyses is not a single row.
     *
     * The first found no safety signal at all. The second came back as worth
     * monitoring - not escalated, so nothing alarming is on screen, but the
     * record shows the app can land in a middle state rather than always saying
     * everything is fine. */
    insert into health.symptom_checkins (subject_id, recorded_at, payload)
    select subj, v.at, v.payload
    from (values
      (date_trunc('day', now()) - interval '12 days', jsonb_build_object(
        'symptoms', jsonb_build_array('Dizziness'),
        'onset','FEW_DAYS','intensity',3,
        'safetyGate', jsonb_build_object('triggered', false, 'severity','MONITOR',
          'reasons', jsonb_build_array('Dizziness on standing, for a few days')),
        'outcome','REASSURED')),
      (date_trunc('day', now()) - interval '5 days', jsonb_build_object(
        'symptoms', jsonb_build_array('Headache'),
        'onset','TODAY','intensity',4,
        'safetyGate', jsonb_build_object('triggered', false, 'severity','NONE',
          'reasons', jsonb_build_array()),
        'outcome','REASSURED'))
    ) as v(at, payload)
    where not exists (
      select 1 from health.symptom_checkins sc
      where sc.subject_id = subj and sc.recorded_at = v.at
    );
  end if;

  -- ── MEDICAL: a training history that climbs ─────────────────────────────
  if mid is not null then
    insert into identity.professional (user_id, category, institution, registry_body)
    values (mid, 'MEDICAL_STUDENT', 'University of KwaZulu-Natal', 'HPCSA')
    on conflict (user_id) do update
      set institution = coalesce(identity.professional.institution, excluded.institution);

    -- The app generates Trainee_0000-9999 at the first submitted run; that
    -- handle is kept if it exists, because a board where every seeded trainee
    -- is called Trainee_4821 looks seeded.
    insert into training.identities (user_id, handle, cohort)
    values (mid, 'Trainee_' || lpad(((abs(hashtext(mid::text)) % 9000) + 1000)::text, 4, '0'),
            'University of KwaZulu-Natal')
    on conflict (user_id) do update
      set cohort = coalesce(training.identities.cohort, excluded.cohort);

    /*
     * Ten runs, climbing, one a day for the last ten days.
     *
     * The Edge Score is the mean of the last ten runs, so ten rows is exactly
     * what it takes to have a stable number rather than a single sample. Each
     * run carries the full metric set because the score breakdown, the spark
     * lines and the supervisor's view all read from it. 40-90 seconds per run
     * keeps every row inside the duration rule.
     */
    base := date_trunc('day', now()) - interval '10 days';
    for i in 1..10 loop
      insert into training.sessions (training_id, started_at, payload)
      select t.training_id,
             base + (i || ' hours')::interval,
             jsonb_build_object(
               'score', 620 + (i * 26),
               'exercise', (array['tremor-hold','suture-path','layered-resistance'])[1 + (i % 3)],
               'difficulty', (array['Beginner','Intermediate','Advanced'])[1 + (i % 3)],
               'durationMs', (40000 + i * 4000),
               'layersCleared', 1 + (i % 3),
               'metrics', jsonb_build_object(
                 'stability', 58 + i * 3,
                 'accuracy', 62 + i * 2,
                 'control', 60 + i * 2,
                 'consistency', 55 + i * 4,
                 'precision', 62 + (i * 26) / 10,
                 'tremorHz', 4.2,
                 'corrections', 12 - i,
                 'pathDeviation', 2.4 - (i / 12.0)
               ))
      from training.identities t
      where t.user_id = mid
        and not exists (
          select 1 from training.sessions s
          where s.training_id = t.training_id
            and s.started_at = base + (i || ' hours')::interval
        );
    end loop;
  end if;

  -- ── DOCTOR: practice details, and runs of their own ─────────────────────
  if did is not null then
    insert into identity.professional (user_id, category, institution, registry_body, registration_number)
    values (did, 'DOCTOR', 'King Edward VIII Hospital', 'HPCSA',
            'MP' || lpad(((abs(hashtext(did::text)) % 900000) + 100000)::text, 7, '0'))
    on conflict (user_id) do update
      set registry_body = coalesce(identity.professional.registry_body, excluded.registry_body),
          institution   = coalesce(identity.professional.institution, excluded.institution);

    insert into training.identities (user_id, handle, cohort)
    values (did, 'Trainee_' || lpad(((abs(hashtext(did::text || 'x')) % 9000) + 1000)::text, 4, '0'),
            'King Edward VIII Hospital')
    on conflict (user_id) do update
      set cohort = coalesce(training.identities.cohort, excluded.cohort);

    base := date_trunc('day', now()) - interval '6 days';
    for i in 1..6 loop
      insert into training.sessions (training_id, started_at, payload)
      select t.training_id,
             base + (i * 7 || ' hours')::interval,
             jsonb_build_object(
               'score', 520 + (i * 22),
               'exercise', (array['suture-path','layered-resistance','tremor-hold'])[1 + (i % 3)],
               'difficulty', (array['Intermediate','Advanced','Intermediate'])[1 + (i % 3)],
               'durationMs', (55000 + i * 3000),
               'layersCleared', 2 + (i % 2),
               'metrics', jsonb_build_object(
                 'stability', 64 + i * 2,
                 'accuracy', 58 + i * 3,
                 'control', 62 + i * 2,
                 'consistency', 60 + i * 3,
                 'precision', 54 + (i * 22) / 10,
                 'tremorHz', 3.8,
                 'corrections', 9 - i,
                 'pathDeviation', 2.1 - (i / 14.0)
               ))
      from training.identities t
      where t.user_id = did
        and not exists (
          select 1 from training.sessions s
          where s.training_id = t.training_id
            and s.started_at = base + (i * 7 || ' hours')::interval
        );
    end loop;
  end if;

  raise notice 'Part 1 done. patient=% medical=% doctor=%',
    pid is not null, mid is not null, did is not null;
end $$;


-- ─────────────────────────────────────────────────────────────
-- PART 2 - the writes that a verification decision consists of.
--
--          Roles and statuses only. No data, no scores, no names.
--          service_role is required because identity.reject_self_promotion()
--          refuses these columns for every other role - the same trigger that
--          stops a trainee promoting themselves from the app.
-- ─────────────────────────────────────────────────────────────
do $$
begin
  if not pg_has_role(current_user, 'service_role', 'member') then
    raise exception
      'This session cannot become service_role, so it cannot write the role and status columns. Part 1 has already written everything else. Approve the medical and doctor accounts from the review desk at #/admin instead - the desk calls identity.decide_review(), which is the audited path the production system uses.';
  end if;
end $$;

set role service_role;

do $$
declare
  mid uuid := nullif(current_setting('demo.medical_uid', true), '')::uuid;
  did uuid := nullif(current_setting('demo.doctor_uid',  true), '')::uuid;
begin
  /* MEDICAL - declared as a student, and verified.
   *
   * INSTITUTION_VERIFIED rather than PROFESSIONAL_VERIFIED because that is what
   * the triage rules award a university enrolment: the institution vouches for
   * the person, not a registry. The drills and the board unlock on either.
   *
   * The role is written too, so the seed does not depend on which option was
   * tapped at signup. */
  if mid is not null then
    update identity.assurance
       set user_type = 'MEDICAL',
           role = 'MEDICAL_STUDENT',
           experience = 'MEDICAL_TRAINEE',
           verification_status = 'INSTITUTION_VERIFIED',
           identity_verified = true,
           updated_at = now()
     where user_id = mid;

    update identity.profiles
       set experience = 'MEDICAL_TRAINEE', updated_at = now()
     where user_id = mid;

    update identity.professional
       set verified_at = coalesce(verified_at, now()),
           expires_at  = coalesce(expires_at, now() + interval '1 year')
     where user_id = mid;
  end if;

  /* DOCTOR - the role, the practice, and NO verification.
   *
   * Left PENDING on purpose: the review desk needs an application that has not
   * been decided, or the demo of approving one has to be faked. Approving this
   * account from the desk is what unlocks the supervisor view on it.
   *
   * Re-running this file puts it back to PENDING, so a second demo starts from
   * the same place. */
  if did is not null then
    update identity.assurance
       set user_type = 'MEDICAL',
           role = 'DOCTOR',
           experience = 'MEDICAL_TRAINEE',
           verification_status = 'PENDING',
           identity_verified = false,
           updated_at = now()
     where user_id = did;

    update identity.profiles
       set experience = 'MEDICAL_TRAINEE', updated_at = now()
     where user_id = did;
  end if;
end $$;

reset role;


-- ─────────────────────────────────────────────────────────────
-- PART 3 - what you got, and proof that nothing else was touched.
--
--          The last column counts accounts you did NOT name. It should equal
--          the number of other accounts you expect, and every one of them
--          should show zero runs and zero panels.
-- ─────────────────────────────────────────────────────────────
select
  u.email,
  coalesce(a.role::text, '(none)') as role,
  coalesce(a.verification_status::text, '(none)') as status,
  coalesce((select count(*) from health.lab_panels lp
            join health.subjects hs on hs.subject_id = lp.subject_id
            where hs.user_id = u.id), 0) as lab_panels,
  coalesce((select count(*) from training.sessions s
            join training.identities ti on ti.training_id = s.training_id
            where ti.user_id = u.id), 0) as runs,
  coalesce((select ti.edge_score from training.identities ti where ti.user_id = u.id), 0) as edge_score,
  case
    when lower(u.email) in (
      lower(nullif(btrim(coalesce(current_setting('demo.patient_email', true), '')), '')),
      lower(nullif(btrim(coalesce(current_setting('demo.medical_email', true), '')), '')),
      lower(nullif(btrim(coalesce(current_setting('demo.doctor_email',  true), '')), ''))
    ) then 'seeded'
    else 'untouched'
  end as what
from auth.users u
left join identity.assurance a on a.user_id = u.id
where u.email not like '%@demo.invalid'
order by what desc, a.role;
