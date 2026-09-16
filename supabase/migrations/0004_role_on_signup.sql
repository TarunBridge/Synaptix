-- ─────────────────────────────────────────────────────────────
-- 0004 — Self-declared role at sign-up, and let trainees save their
--        professional record.
--
-- THREE BUGS FIXED HERE
--
-- 1) EVERY ACCOUNT BECAME A PATIENT.
--    identity.assurance is system-concluded: the client has a SELECT
--    policy but deliberately no INSERT/UPDATE policy, so the only writer
--    is the on_auth_user_created trigger. That trigger hard-coded
--    'PATIENT'. Signing up as a doctor or trainee nurse therefore always
--    produced role=PATIENT. Fixed by reading the intent the user chose
--    during onboarding out of raw_user_meta_data.
--
--    SECURITY: self-selection can NEVER grant trust. A medical intent
--    yields at most:
--        user_type = MEDICAL,  verification_status = PENDING
--    PENDING grants no professional capability. Promotion to
--    INSTITUTION_VERIFIED / PROFESSIONAL_VERIFIED remains the exclusive
--    preserve of the verification service (service_role), and the
--    assurance_no_self_promotion trigger from 0001 still blocks any
--    attempt to climb. The worst a hostile client can do is claim
--    PENDING, which is exactly what an honest one does.
--
-- 2) "ENTER SYNAPTIX" DID NOTHING for trainees/professionals.
--    identity.professional had a SELECT policy but no INSERT policy, so
--    the client's insert was refused by RLS. createAccountSupabase threw,
--    the exception propagated out of the button handler, and navigation
--    never ran — a dead button with no visible error. Owners may now
--    insert their OWN unverified professional row.
--
--    SECURITY: the policy pins user_id = auth.uid(), and verified_at /
--    expires_at are NOT client-writable (no UPDATE policy), so a user can
--    assert "I say I am a nurse at X" but cannot assert "and this was
--    verified on this date".
--
-- 3) experience was read from the wrong table.
--    identity.profiles.experience exists; identity.assurance.experience
--    never did. The app read the latter, got undefined every time, and
--    fell back to the patient experience. The column is added to
--    assurance here so both agree and one read answers the question.
--
-- RUN: SQL Editor → paste ALL of it → Run.
-- ─────────────────────────────────────────────────────────────

-- 1) Mirror the experience onto assurance so a single row answers
--    "who is this and what may they see".
alter table identity.assurance
  add column if not exists experience identity.experience_profile not null default 'PATIENT';

-- 2) Let an owner file their own (unverified) professional claim.
drop policy if exists professional_insert_own on identity.professional;
create policy professional_insert_own on identity.professional
  for insert to authenticated
  with check (user_id = auth.uid());

-- Allow correcting institution/registry before review, but never the
-- verification outcome.
drop policy if exists professional_update_own on identity.professional;
create policy professional_update_own on identity.professional
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and verified_at is null);

grant insert, update on identity.professional to authenticated;

-- 3) Provisioner now honours the self-declared intent, safely capped.
create or replace function identity.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  meta_role   text := nullif(trim(new.raw_user_meta_data ->> 'role'), '');
  v_user_type identity.user_type          := 'PATIENT';
  v_role      identity.role               := 'PATIENT';
  v_status    identity.verification_status:= 'UNVERIFIED';
  v_exp       identity.experience_profile := 'PATIENT';
begin
  -- Map the claim onto the enums. Anything unrecognised stays PATIENT.
  if meta_role in ('MEDICAL_STUDENT','DOCTOR','NURSE','ALLIED_HEALTH') then
    v_user_type := 'MEDICAL';
    v_role      := meta_role::identity.role;
    -- Self-selection buys PENDING and nothing more.
    v_status    := 'PENDING';
    v_exp       := 'MEDICAL_TRAINEE';
  end if;

  begin
    insert into identity.profiles (user_id, legal_name, display_name, experience)
    values (
      new.id,
      coalesce(nullif(trim(new.raw_user_meta_data ->> 'legal_name'), ''), 'Synaptix User'),
      coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'User'),
      v_exp)
    on conflict (user_id) do nothing;
  exception when others then
    raise warning 'synaptix: profile provision failed for %: %', new.id, sqlerrm;
  end;

  begin
    insert into identity.assurance
      (user_id, user_type, role, verification_status, identity_verified, experience)
    values (new.id, v_user_type, v_role, v_status, false, v_exp)
    on conflict (user_id) do nothing;
  exception when others then
    raise warning 'synaptix: assurance provision failed for %: %', new.id, sqlerrm;
  end;

  begin
    insert into health.subjects (user_id) values (new.id)
    on conflict (user_id) do nothing;
  exception when others then
    raise warning 'synaptix: subject provision failed for %: %', new.id, sqlerrm;
  end;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function identity.handle_new_user();

-- 4) An account created BEFORE this migration has role=PATIENT frozen in.
--    Re-align assurance to whatever the profile says, so existing test
--    users are not stuck in the wrong experience.
--    ORDERING NOTE: this backfill is deliberately DEFERRED to the very end
--    of the file (section 7). identity.reject_self_promotion() blocks any
--    non-service_role write to role/user_type/verification_status, and it
--    does not learn about the legitimate self-declaration path until
--    section 6 redefines it. Running the backfill here raised:
--        42501: assurance fields are set by the verification service,
--               not the account holder
--    See section 7.

-- ─────────────────────────────────────────────────────────────
-- 5) Declaring a role AFTER the auth user already exists.
--
--    The email-OTP step creates the auth user at the very start of
--    onboarding, long before the user picks doctor / nurse / trainee. The
--    trigger therefore provisions them as PATIENT, and the client cannot
--    correct it because assurance has no client INSERT/UPDATE policy
--    (by design — it is system-concluded).
--
--    This SECURITY DEFINER RPC is the one narrow, audited doorway. It
--    applies exactly the same cap as the trigger: a self-declared medical
--    role can only ever reach PENDING.
--
--    It CANNOT be used to escalate:
--      • operates solely on auth.uid() — no user_id argument exists
--      • refuses once identity_verified is true or the status has already
--        been concluded by the review service
--      • silently downgrades any unrecognised or privileged claim
--        (e.g. SYNAPTIX_ADMIN) to PATIENT
-- ─────────────────────────────────────────────────────────────
create or replace function public.declare_role(claim text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  uid         uuid := auth.uid();
  v_user_type identity.user_type          := 'PATIENT';
  v_role      identity.role               := 'PATIENT';
  v_status    identity.verification_status:= 'UNVERIFIED';
  v_exp       identity.experience_profile := 'PATIENT';
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  if claim in ('MEDICAL_STUDENT','DOCTOR','NURSE','ALLIED_HEALTH') then
    v_user_type := 'MEDICAL';
    v_role      := claim::identity.role;
    v_status    := 'PENDING';
    v_exp       := 'MEDICAL_TRAINEE';
  end if;

  update identity.assurance
     set user_type           = v_user_type,
         role                = v_role,
         experience          = v_exp,
         verification_status = v_status,
         updated_at          = now()
   where user_id = uid
     -- Never overwrite a decision the verification service already made.
     and identity_verified = false
     and verification_status in ('UNVERIFIED','PENDING');

  update identity.profiles
     set experience = v_exp, updated_at = now()
   where user_id = uid;
end $$;

revoke execute on function public.declare_role(text) from public, anon;
grant  execute on function public.declare_role(text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6) Teach the anti-self-promotion backstop about the ONE legitimate
--    self-service transition.
--
--    identity.reject_self_promotion() (0001) blocks every non-service_role
--    update to assurance. That is correct and stays. But it also blocked
--    declare_role(), so a trainee could never record their own claim.
--
--    The exemption below is deliberately tiny and provably non-escalating:
--      • only active inside declare_role(), which sets a transaction-local
--        flag that no client can set through PostgREST
--      • the RESULTING ROW is re-checked against the safe envelope, so even
--        if the flag leaked, the only reachable states are
--            PATIENT / UNVERIFIED           (no capability)
--            MEDICAL / PENDING              (no capability)
--      • identity_verified must remain false
--    Any other target still raises, exactly as before.
-- ─────────────────────────────────────────────────────────────
create or replace function identity.reject_self_promotion()
returns trigger
language plpgsql
as $$
begin
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  -- Narrow, self-service declaration path (public.declare_role).
  if coalesce(current_setting('synaptix.declaring_role', true), '') = 'on'
     and new.identity_verified = false
     and (
       (new.user_type = 'PATIENT'
        and new.role = 'PATIENT'
        and new.verification_status = 'UNVERIFIED')
       or
       (new.user_type = 'MEDICAL'
        and new.role in ('MEDICAL_STUDENT','DOCTOR','NURSE','ALLIED_HEALTH')
        and new.verification_status = 'PENDING')
     )
  then
    return new;
  end if;

  if new.role is distinct from old.role
     or new.verification_status is distinct from old.verification_status
     or new.identity_verified is distinct from old.identity_verified
     or new.user_type is distinct from old.user_type then
    raise exception
      'assurance fields are set by the verification service, not the account holder'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

-- Re-declare declare_role so it raises the flag for its own statement only.
create or replace function public.declare_role(claim text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  uid         uuid := auth.uid();
  v_user_type identity.user_type          := 'PATIENT';
  v_role      identity.role               := 'PATIENT';
  v_status    identity.verification_status:= 'UNVERIFIED';
  v_exp       identity.experience_profile := 'PATIENT';
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  if claim in ('MEDICAL_STUDENT','DOCTOR','NURSE','ALLIED_HEALTH') then
    v_user_type := 'MEDICAL';
    v_role      := claim::identity.role;
    v_status    := 'PENDING';
    v_exp       := 'MEDICAL_TRAINEE';
  end if;

  -- Transaction-local; cleared automatically at commit/rollback.
  perform set_config('synaptix.declaring_role', 'on', true);

  update identity.assurance
     set user_type           = v_user_type,
         role                = v_role,
         experience          = v_exp,
         verification_status = v_status,
         updated_at          = now()
   where user_id = uid
     and identity_verified = false
     and verification_status in ('UNVERIFIED','PENDING');

  update identity.profiles
     set experience = v_exp, updated_at = now()
   where user_id = uid;

  perform set_config('synaptix.declaring_role', 'off', true);
end $$;

revoke execute on function public.declare_role(text) from public, anon;
grant  execute on function public.declare_role(text) to authenticated;


-- ─────────────────────────────────────────────────────────────
-- 7) Backfill, now that the backstop understands the safe envelope.
--
--    An account created BEFORE this migration has role=PATIENT frozen into
--    identity.assurance even though identity.profiles may say
--    MEDICAL_TRAINEE. Re-align the two so existing test users are not stuck
--    in the wrong experience.
--
--    This must run AFTER section 6, otherwise reject_self_promotion() sees
--    a plain UPDATE from a non-service_role session and raises 42501.
--    The same safe envelope applies: PATIENT/UNVERIFIED or MEDICAL/PENDING,
--    never identity_verified, never a concluded status.
-- ─────────────────────────────────────────────────────────────
do $$
begin
  perform set_config('synaptix.declaring_role', 'on', true);

  update identity.assurance a
  set    experience = p.experience,
         user_type  = case when p.experience = 'MEDICAL_TRAINEE'
                           then 'MEDICAL'::identity.user_type
                           else 'PATIENT'::identity.user_type end,
         role       = case when p.experience = 'MEDICAL_TRAINEE'
                           then case when a.role = 'PATIENT'
                                     then 'MEDICAL_STUDENT'::identity.role
                                     else a.role end
                           else 'PATIENT'::identity.role end,
         verification_status = case
           when p.experience = 'MEDICAL_TRAINEE' then 'PENDING'::identity.verification_status
           else 'UNVERIFIED'::identity.verification_status end,
         updated_at = now()
  from   identity.profiles p
  where  p.user_id = a.user_id
    and  a.experience is distinct from p.experience
    -- Never touch an account the verification service has already ruled on.
    and  a.identity_verified = false
    and  a.verification_status in ('UNVERIFIED','PENDING');

  perform set_config('synaptix.declaring_role', 'off', true);
end $$;
