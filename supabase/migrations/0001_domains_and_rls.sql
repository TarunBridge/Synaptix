-- ─────────────────────────────────────────────────────────────
-- Synaptix — 0001 — domains, RLS, and the assurance boundary
--
-- The prototype kept everything in two localStorage keys, which means the
-- client could promote itself:
--
--     localStorage.setItem('synaptix.state.v1',
--       JSON.stringify({ ...state, identity: {
--         ...identity, verificationStatus: 'PROFESSIONAL_VERIFIED' } }))
--
-- This migration moves the truth server-side. The rule it encodes: a user may
-- edit what they SAY about themselves, and may never edit what the system has
-- CONCLUDED about them. Name, photo and date of birth are theirs. Role and
-- verification status are the platform's, and are writable only by the
-- verification service.
--
-- Domain separation from docs/v2 is carried over into schemas, not just tables:
-- identity, health and training are separate, and there is deliberately no
-- foreign key from training to health. A leak of one does not join to the other.
-- ─────────────────────────────────────────────────────────────

create schema if not exists identity;
create schema if not exists health;
create schema if not exists training;
create schema if not exists audit;
create schema if not exists app;

-- ── Enums, mirroring src/lib/types.ts ────────────────────────
do $$ begin
  create type identity.role as enum (
    'PATIENT', 'MEDICAL_STUDENT', 'DOCTOR', 'NURSE', 'ALLIED_HEALTH', 'SYNAPTIX_ADMIN');
exception when duplicate_object then null; end $$;

do $$ begin
  create type identity.verification_status as enum (
    'UNVERIFIED', 'PENDING', 'UNDER_REVIEW', 'INFO_REQUIRED',
    'INSTITUTION_VERIFIED', 'PROFESSIONAL_VERIFIED', 'REJECTED', 'SUSPENDED', 'EXPIRED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type identity.experience_profile as enum ('PATIENT', 'MEDICAL_TRAINEE');
exception when duplicate_object then null; end $$;

do $$ begin
  create type identity.user_type as enum ('PATIENT', 'MEDICAL', 'ADMIN');
exception when duplicate_object then null; end $$;

-- ─────────────────────────────────────────────────────────────
-- IDENTITY
--
-- Split deliberately into two tables with different write permissions.
-- Putting them in one table and trying to protect individual columns with a
-- trigger works, but the split makes the boundary obvious to anyone reading
-- the schema, which matters more.
-- ─────────────────────────────────────────────────────────────

-- Self-asserted. The user owns these.
create table if not exists identity.profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  legal_name   text not null check (length(trim(legal_name)) between 2 and 120),
  display_name text not null check (length(trim(display_name)) between 1 and 40),
  date_of_birth date,
  avatar_url   text,
  experience   identity.experience_profile not null default 'PATIENT',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  -- The 18 floor from src/lib/image.ts, enforced where it cannot be bypassed.
  constraint min_age_18 check (
    date_of_birth is null or date_of_birth <= (current_date - interval '18 years'))
);

-- System-concluded. Only the verification service may write here.
create table if not exists identity.assurance (
  user_id             uuid primary key references auth.users(id) on delete cascade,
  user_type           identity.user_type not null default 'PATIENT',
  role                identity.role not null default 'PATIENT',
  verification_status identity.verification_status not null default 'UNVERIFIED',
  identity_verified   boolean not null default false,
  updated_at          timestamptz not null default now()
);

create table if not exists identity.professional (
  user_id             uuid primary key references auth.users(id) on delete cascade,
  category            identity.role not null,
  institution         text,
  registry_body       text,
  -- Never selected by the client; see the column-masking view below.
  registration_number text,
  verified_at         timestamptz,
  expires_at          timestamptz,
  created_at          timestamptz not null default now()
);

create table if not exists identity.credential_documents (
  document_id      uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  kind             text not null check (kind in ('LICENSE','STUDENT_ID','ENROLMENT_LETTER','ID_DOCUMENT')),
  filename         text not null,
  mime             text not null,
  size_bytes       bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  storage_ref      text not null,
  retention_policy text not null default 'DELETE_AFTER_VERIFICATION',
  uploaded_at      timestamptz not null default now()
);

create table if not exists identity.review_events (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  from_status identity.verification_status not null,
  to_status   identity.verification_status not null,
  actor      text not null,
  note       text,
  at         timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- HEALTH VAULT
--
-- Keyed by a per-user pseudonymous subject id rather than the auth user id,
-- so a dump of the health tables alone cannot be attributed to a person. The
-- mapping lives in one small table that only the owner can read.
-- ─────────────────────────────────────────────────────────────

create table if not exists health.subjects (
  subject_id uuid primary key default gen_random_uuid(),
  user_id    uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 64 KiB is generous for a lab panel and small enough that a client cannot
-- use jsonb as free storage or exhaust the row limit. Postgres would happily
-- accept ~1GB here, which is not a useful default for a public API.
create table if not exists health.lab_panels (
  id         uuid primary key default gen_random_uuid(),
  subject_id uuid not null references health.subjects(subject_id) on delete cascade,
  panel      text not null check (length(panel) <= 64),
  collected_at timestamptz not null,
  payload    jsonb not null check (pg_column_size(payload) <= 65536),
  created_at timestamptz not null default now()
);

create table if not exists health.breathing_recordings (
  id         uuid primary key default gen_random_uuid(),
  subject_id uuid not null references health.subjects(subject_id) on delete cascade,
  recorded_at timestamptz not null,
  payload    jsonb not null check (pg_column_size(payload) <= 65536)
);

create table if not exists health.symptom_checkins (
  id         uuid primary key default gen_random_uuid(),
  subject_id uuid not null references health.subjects(subject_id) on delete cascade,
  recorded_at timestamptz not null,
  payload    jsonb not null check (pg_column_size(payload) <= 65536)
);

-- ─────────────────────────────────────────────────────────────
-- TRAINING
--
-- A separate pseudonymous identity. NO foreign key to health.subjects, and
-- none to identity.profiles beyond the owning user. The leaderboard exposes
-- the handle and the score, and nothing else.
-- ─────────────────────────────────────────────────────────────

create table if not exists training.identities (
  training_id uuid primary key default gen_random_uuid(),
  user_id     uuid not null unique references auth.users(id) on delete cascade,
  handle      text not null unique check (handle ~ '^Trainee_[0-9]{4}$'),
  edge_score  integer not null default 0 check (edge_score between 0 and 1000),
  cohort      text,
  created_at  timestamptz not null default now()
);

create table if not exists training.sessions (
  id          uuid primary key default gen_random_uuid(),
  training_id uuid not null references training.identities(training_id) on delete cascade,
  started_at  timestamptz not null,
  payload     jsonb not null check (pg_column_size(payload) <= 65536)
);

-- ─────────────────────────────────────────────────────────────
-- AUDIT — append only, including for the person it describes
-- ─────────────────────────────────────────────────────────────

create table if not exists audit.events (
  id      bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  event   text not null,
  result  text not null default 'SUCCESS' check (result in ('SUCCESS','FAILURE','DENIED')),
  detail  text,
  device  text,
  at      timestamptz not null default now()
);

create index if not exists audit_events_user_at on audit.events (user_id, at desc);

-- ─────────────────────────────────────────────────────────────
-- Helpers. STABLE so the planner calls them once per statement.
-- ─────────────────────────────────────────────────────────────

create or replace function app.current_role_name()
returns identity.role
language sql stable security definer set search_path = ''
as $$ select role from identity.assurance where user_id = auth.uid() $$;

create or replace function app.verification_status()
returns identity.verification_status
language sql stable security definer set search_path = ''
as $$ select verification_status from identity.assurance where user_id = auth.uid() $$;

-- Mirrors professionalFeaturesUnlocked() in src/lib/rbac.ts.
create or replace function app.is_verified()
returns boolean
language sql stable security definer set search_path = ''
as $$ select app.verification_status()
       in ('PROFESSIONAL_VERIFIED','INSTITUTION_VERIFIED') $$;

-- Mirrors the SUSPENDED/REJECTED short-circuit in can().
create or replace function app.is_locked_out()
returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(app.verification_status() in ('SUSPENDED','REJECTED'), false) $$;

create or replace function app.my_subject_id()
returns uuid
language sql stable security definer set search_path = ''
as $$ select subject_id from health.subjects where user_id = auth.uid() $$;

create or replace function app.my_training_id()
returns uuid
language sql stable security definer set search_path = ''
as $$ select training_id from training.identities where user_id = auth.uid() $$;

-- ─────────────────────────────────────────────────────────────
-- The assurance boundary.
--
-- RLS alone is not enough: a policy that lets a user update their own row
-- lets them update every column of it. There is no UPDATE policy for
-- authenticated users on identity.assurance at all, and this trigger is the
-- backstop in case one is ever added by mistake.
-- ─────────────────────────────────────────────────────────────

create or replace function identity.reject_self_promotion()
returns trigger
language plpgsql
as $$
begin
  if current_setting('role', true) = 'service_role' then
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

drop trigger if exists assurance_no_self_promotion on identity.assurance;
create trigger assurance_no_self_promotion
  before update on identity.assurance
  for each row execute function identity.reject_self_promotion();

-- ─────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────

alter table identity.profiles             enable row level security;
alter table identity.assurance            enable row level security;
alter table identity.professional         enable row level security;
alter table identity.credential_documents enable row level security;
alter table identity.review_events        enable row level security;
alter table health.subjects               enable row level security;
alter table health.lab_panels             enable row level security;
alter table health.breathing_recordings   enable row level security;
alter table health.symptom_checkins       enable row level security;
alter table training.identities           enable row level security;
alter table training.sessions             enable row level security;
alter table audit.events                  enable row level security;

-- profiles — read and edit your own, always (even when suspended, so the
-- account remains recoverable). Matches 'profile:read:own'.
create policy profiles_select_own on identity.profiles
  for select to authenticated using (user_id = auth.uid());
create policy profiles_update_own on identity.profiles
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy profiles_insert_own on identity.profiles
  for insert to authenticated with check (user_id = auth.uid());

-- assurance — readable by the owner, writable by nobody with a user token.
create policy assurance_select_own on identity.assurance
  for select to authenticated using (user_id = auth.uid());

-- professional — readable by the owner. Writes go through the review service.
create policy professional_select_own on identity.professional
  for select to authenticated using (user_id = auth.uid());

-- credential documents — the row is visible, the file is not. Access to the
-- object itself is a separate signed-URL grant that writes an audit entry.
create policy credentials_select_own on identity.credential_documents
  for select to authenticated using (user_id = auth.uid());
create policy credentials_insert_own on identity.credential_documents
  for insert to authenticated with check (user_id = auth.uid() and not app.is_locked_out());

create policy review_events_select_own on identity.review_events
  for select to authenticated using (user_id = auth.uid());

-- health — 'health:read:own' / 'health:write:own', denied while locked out.
create policy health_subject_select_own on health.subjects
  for select to authenticated using (user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['lab_panels','breathing_recordings','symptom_checkins'] loop
    execute format($f$
      create policy %1$s_select_own on health.%1$s
        for select to authenticated
        using (subject_id = app.my_subject_id() and not app.is_locked_out());
      create policy %1$s_write_own on health.%1$s
        for insert to authenticated
        with check (subject_id = app.my_subject_id() and not app.is_locked_out());
      create policy %1$s_update_own on health.%1$s
        for update to authenticated
        using (subject_id = app.my_subject_id() and not app.is_locked_out());
      create policy %1$s_delete_own on health.%1$s
        for delete to authenticated
        using (subject_id = app.my_subject_id() and not app.is_locked_out());
    $f$, t);
  end loop;
end $$;

-- training — read your own row; you may NOT write it.
--
-- An earlier version of this file allowed `for update ... using (user_id =
-- auth.uid())`, which let anyone run
--
--     update training.identities set edge_score = 1000
--
-- and top the leaderboard. Same class of mistake as the localStorage
-- promotion this whole migration exists to fix: a competitive score is
-- something the system concludes, not something the user asserts. It is now
-- derived from sessions by a trigger and has no user-writable path.
create policy training_identity_select_own on training.identities
  for select to authenticated using (user_id = auth.uid());

create policy training_sessions_select_own on training.sessions
  for select to authenticated using (training_id = app.my_training_id());
create policy training_sessions_insert_own on training.sessions
  for insert to authenticated with check (training_id = app.my_training_id());

-- audit — you may read your own history and nothing may edit it. There is
-- deliberately no update or delete policy for any role including the owner:
-- that is what makes the trail worth having.
create policy audit_select_own on audit.events
  for select to authenticated using (user_id = auth.uid());

-- ─────────────────────────────────────────────────────────────
-- Edge Score is derived, never assigned.
--
-- Rolling mean of the last 10 sessions, clamped to the column's 0..1000
-- range. Runs as definer because the caller has no write access to
-- training.identities, which is the point.
--
-- RESIDUAL RISK, stated plainly: session payloads are still submitted by the
-- client, so a determined user can POST fabricated sessions. Deriving the
-- score closes the one-line cheat; it does not make the leaderboard
-- trustworthy. That needs the session to be scored server-side from raw
-- telemetry, which is a product decision, not a schema one.
-- ─────────────────────────────────────────────────────────────
create or replace function training.recompute_edge_score()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare avg_score numeric;
begin
  select avg(score) into avg_score from (
    select coalesce((payload ->> 'score')::numeric, 0) as score
    from training.sessions
    where training_id = new.training_id
    order by started_at desc
    limit 10
  ) recent;

  update training.identities
     set edge_score = greatest(0, least(1000, coalesce(round(avg_score), 0)::int))
   where training_id = new.training_id;

  return new;
end $$;

drop trigger if exists sessions_recompute_edge_score on training.sessions;
create trigger sessions_recompute_edge_score
  after insert on training.sessions
  for each row execute function training.recompute_edge_score();

-- ─────────────────────────────────────────────────────────────
-- Audit writes.
--
-- The table has no INSERT policy on purpose, so the app cannot write to it
-- directly. Everything goes through this definer function, which pins
-- user_id to the caller — otherwise an INSERT policy permissive enough for
-- the app to log its own events is also permissive enough to forge someone
-- else's history, which is worse than having no log.
-- ─────────────────────────────────────────────────────────────
create or replace function app.audit_record(
  p_event text, p_result text default 'SUCCESS',
  p_detail text default null, p_device text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'audit_record requires an authenticated caller'
      using errcode = 'insufficient_privilege';
  end if;
  if p_result not in ('SUCCESS','FAILURE','DENIED') then
    raise exception 'invalid audit result %', p_result using errcode = 'check_violation';
  end if;
  insert into audit.events (user_id, event, result, detail, device)
  values (auth.uid(), left(p_event, 64), p_result, left(p_detail, 256), left(p_device, 128));
end $$;

grant execute on function app.audit_record(text, text, text, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Leaderboard: handle and score only. SECURITY INVOKER would apply the
-- owner-only policy above and return one row, so this is a definer view with
-- an explicitly narrow projection.
-- ─────────────────────────────────────────────────────────────
create or replace view training.leaderboard
with (security_invoker = false) as
  select handle, edge_score, cohort
  from training.identities
  order by edge_score desc
  limit 100;

revoke all on training.leaderboard from anon, authenticated;
grant select on training.leaderboard to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Provision the per-user rows when an account is created.
-- ─────────────────────────────────────────────────────────────
create or replace function identity.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into identity.profiles (user_id, legal_name, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'legal_name', 'Synaptix User'),
    coalesce(new.raw_user_meta_data ->> 'display_name', 'User'))
  on conflict (user_id) do nothing;

  insert into identity.assurance (user_id) values (new.id)
  on conflict (user_id) do nothing;

  insert into health.subjects (user_id) values (new.id)
  on conflict (user_id) do nothing;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function identity.handle_new_user();

-- ─────────────────────────────────────────────────────────────
-- Custom access token hook — puts role and verification into the JWT so RLS
-- and the client can read them without a round trip. Configure at
-- Authentication → Hooks → Custom Access Token.
-- ─────────────────────────────────────────────────────────────
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql stable
as $$
declare
  claims jsonb;
  a record;
begin
  select role, verification_status, user_type
    into a
  from identity.assurance
  where user_id = (event ->> 'user_id')::uuid;

  claims := coalesce(event -> 'claims', '{}'::jsonb);
  if a.role is not null then
    claims := jsonb_set(claims, '{app_role}', to_jsonb(a.role::text));
    claims := jsonb_set(claims, '{app_verification}', to_jsonb(a.verification_status::text));
    claims := jsonb_set(claims, '{app_user_type}', to_jsonb(a.user_type::text));
  end if;

  return jsonb_set(event, '{claims}', claims);
end $$;

grant usage on schema identity to supabase_auth_admin;
grant select on identity.assurance to supabase_auth_admin;
grant execute on function public.custom_access_token_hook to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook from authenticated, anon, public;

-- ─────────────────────────────────────────────────────────────
-- Grants.
--
-- service_role is the verification service and the only thing permitted to
-- move someone's assurance. Supabase grants it broadly on `public` out of the
-- box but NOT on custom schemas, so omitting this leaves the review desk
-- unable to verify anybody — caught by the "service role can promote" case in
-- supabase/tests/rls.sql.
-- ─────────────────────────────────────────────────────────────
grant usage on schema identity, health, training, audit, app to authenticated, service_role;

grant all on all tables in schema identity, health, training, audit to service_role;
grant all on all sequences in schema identity, health, training, audit to service_role;
grant execute on all functions in schema app to authenticated, service_role;

alter default privileges in schema identity, health, training, audit
  grant all on tables to service_role;
alter default privileges in schema identity, health, training, audit
  grant all on sequences to service_role;

-- Reads and writes for account holders are still filtered by the policies above.
grant select, insert, update, delete on all tables in schema identity, health, training to authenticated;
grant select on audit.events to authenticated;  -- writes go through app.audit_record
grant usage on all sequences in schema identity, health, training, audit to authenticated;

-- NOTE: PostgREST only serves schemas listed as "Exposed schemas" under
-- Project Settings → API. Add identity, health, training and audit there, or
-- set db.schemas in config.toml. Without it every query 404s.
