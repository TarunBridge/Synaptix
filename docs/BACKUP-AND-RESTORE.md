# Backup and restore: what to do if you are told to delete the database

Three questions get asked, and they are different:

1. "Delete the database" — usually means **wipe the data**, not drop the product.
2. "Can you get it back?" — only if a copy existed beforehand.
3. "Delete the users" — an erasure request, which is a legal action, not a technical one.

The single thing that decides whether you can restore anything is whether you took
a copy **before** anyone asked. So the first section is the only one that matters
today.

---

## 1. Take a copy now, before you need it

You cannot restore what you never saved. Do this once, keep it off the machine.

### The whole database

Supabase dashboard -> **Database -> Backups**. Paid plans keep daily physical
backups and offer a download; the free plan does not, which means the copy below is
the only one you have.

Your own logical dump, which works on any plan:

```powershell
supabase db dump --db-url "postgresql://postgres:YOUR-DB-PASSWORD@db.qljglzlnlbypjeagtukr.supabase.co:5432/postgres" -f synaptix-full-2026-11-05.sql
```

That one file holds the schema, the row-level security policies, the functions, the
triggers **and** the data. It is the single most valuable file you own.

Two more copies worth having, because they are small and answer different questions:

```powershell
# schema only - the shape of the database, no personal data
supabase db dump --db-url "..." --schema public,identity,health,training,audit,app -f synaptix-schema.sql
```

```powershell
# users only - auth accounts, without health or training data
supabase db dump --db-url "..." --data-only --schema auth -f synaptix-users-2026-11-05.sql
```

**Store all three encrypted, off the laptop.** A USB stick and an encrypted archive
in a cloud drive you control is enough. Do not commit them: they contain personal
information, and a repository is not an appropriate store for that.

### Prove the copy is usable, once

A backup nobody has restored is a guess. Restore it into a scratch project and run
the adversarial suite against it:

```powershell
psql "postgresql://postgres:PASSWORD@db.SCRATCH-PROJECT.supabase.co:5432/postgres" -f synaptix-full-2026-11-05.sql
```

```powershell
npm run test:db
```

If the fifty attacks still fail, the restore worked and the rules came back with the
data. That is the sentence to say when asked whether the backup is any good.

---

## 2. "Delete the database"

Ask one question before touching anything: **the data, or the whole project?** They
are very different, and doing the second when they meant the first is unrecoverable.

### If they mean the data

You do not drop the project. You empty it, in an order that respects the foreign
keys, keeping the schema and every policy:

```sql
-- Everything except the schema. Run in this order; the cascade at the end
-- takes health, training, review and audit rows with it.
begin;

delete from storage.objects where bucket_id = 'credentials';

delete from health.symptom_checkins;
delete from health.breathing_recordings;
delete from health.lab_panels;
delete from health.subjects;

delete from training.sessions;
delete from training.identities;

delete from identity.review_events;
delete from identity.credential_documents;
delete from identity.triage;
delete from identity.professional;
delete from identity.profiles;
delete from identity.assurance;

-- auth.users last: every table above references it.
delete from auth.users;

commit;

-- Verify: all six must return 0.
select
  (select count(*) from auth.users)          as users,
  (select count(*) from identity.profiles)   as profiles,
  (select count(*) from health.lab_panels)   as labs,
  (select count(*) from training.sessions)   as sessions,
  (select count(*) from identity.admins)     as admins,
  (select count(*) from audit.events)        as audit;
```

Note that `identity.admins` is deliberately **not** deleted: without it nobody can
sign into the review desk afterwards, and you would have to re-add the reviewer by
hand before anything else works.

### If they mean the project

Supabase dashboard -> **Project Settings -> General -> Delete project**. That removes
the database, the storage bucket, the auth users, the edge functions and the URL.

Before pressing it, confirm all four of these exist:

- [ ] `synaptix-full-<date>.sql` — schema and data
- [ ] The three edge functions in source control (`send-sms`)
- [ ] Any storage objects you need (credential documents are personal data — ask
      whether they should survive at all before keeping them)
- [ ] The app itself, in Git, with the migrations

---

## 3. Restore it

### Restore the data

Into the same project, if the schema survived:

```powershell
psql "postgresql://postgres:PASSWORD@db.qljglzlnlbypjeagtukr.supabase.co:5432/postgres" -f synaptix-full-2026-11-05.sql
```

Into a new project, if the old one was deleted: create the project, then run **every
migration in order first**, then the data dump. Migrations first matters, because the
dump assumes the tables exist.

```powershell
# 0001 to 0013, in order, through the SQL Editor or psql
```

Then the data, then this:

```sql
select count(*) from auth.users;          -- users are back
select count(*) from health.lab_panels;   -- so is the health data
select count(*) from training.sessions;   -- and training
```

### Restore the users specifically

Two cases, and only one of them is clean.

**You have the auth dump.** Restore just that file. Password hashes, email addresses,
confirmed status and MFA factors all come back, so people sign in with the same
password they had before:

```powershell
psql "postgresql://postgres:PASSWORD@db.PROJECT.supabase.co:5432/postgres" -f synaptix-users-2026-11-05.sql
```

**You do not have it.** Then the accounts are gone and cannot be recovered. What you
can do is re-invite the same email addresses: sign-up, or a password reset email,
creates a fresh account. Their health and training rows would need re-linking, and
`identity.profiles.user_id` is a new uuid, so the old rows no longer attach to
anyone. Say this plainly rather than implying a recovery that does not exist.

### After any restore, run this

```powershell
npm run test:db
```

Fifty attacks that must fail. Data alone is not a restore — the row-level security
has to come back with it, and this is the only check that proves it did.

---

## 4. "Delete the users"

This is the one to answer carefully, because it is a legal action rather than a
technical request.

**In the app**, a person deletes their own account from Profile -> Your data ->
Delete my account. That calls `erase_my_account()`, which cascades through profiles,
health, training and MFA factors, and leaves one audit row saying the deletion
happened. That is the correct path for a real request.

**By hand, for a specific person**, from the SQL Editor:

```sql
select public.erase_my_account();  -- only ever for the signed-in caller
```

or, for an administrator action on someone else:

```sql
delete from auth.users where email = 'person@example.com';
-- everything that references them goes with it, by cascade
```

**Should it be restorable?** Legally, no — and this distinction is one a panel will
respect:

> "A deletion request is about a person, not about the system. Once we erase an
> account, we do not keep a copy of that person's data to restore from, because
> keeping it would defeat the request. What we keep is the audit record that the
> deletion happened, holding no health data. Our backups are retained for a defined
> period and then destroyed on the same principle."

So: the **platform** is restorable from the dump. An **erased individual** is not, by
design. If you are asked to delete every user for a demonstration and then restore
them, take the auth dump first, say out loud that you are doing so, and delete it
afterwards.

---

## 5. What to say, in one breath

> "The code is not in the database. The schema rebuilds from thirteen migrations, the
> data restores from a dump we take before every release, and the fifty adversarial
> tests prove the security rules came back with it. An individual erasure request is
> different: we remove the person and keep only the audit record, because keeping a
> copy to restore from would defeat the request."

---

## The five-minute version, if there is no time

1. `supabase db dump` into a file, now.
2. Store it off the laptop.
3. Delete order: storage, health, training, identity, `auth.users` last.
4. Restore: migrations first, then the dump, then `npm run test:db`.
5. Users: restorable only from the auth dump; an individual erasure is not, by design.
