# Demo data

Four scripts, all optional, all for the four-login demo. Run them in the
Supabase **SQL Editor** after the accounts exist in the app.

The step-by-step version of this page, with what each login should show and
what to do when something is empty, is `docs/DEMO-ACCOUNTS.md`.

| File | What it does | Undo |
| --- | --- | --- |
| `seed-demo-phones.sql` | Four accounts in one pass: lab results for the patient, verification and ten training runs for the medical account, practice details and six runs for the doctor (left `PENDING` on purpose), and desk membership plus the `SYNAPTIX_ADMIN` role for the admin | Delete the rows, or delete the account |
| `seed-board-fillers.sql` | Twelve labelled filler rows so the leaderboard is not a list of one | `delete from auth.users where email like '%@demo.invalid';` |
| `pre-presentation-check.sql` | Twelve `READY` / `CHECK` / `PROBLEM` lines covering the schema version, the queue, the reviewer, the accounts, the supervisor view and whether anything is actually pending | Nothing - it is all reads |
| `demo-refusals.sql` | The commands to run live when somebody asks whether the app can be talked into privilege it does not have: RLS, the assurance trigger, the audit trail, and the supervisor check | Nothing - it ends with `reset role;` |
| `make-admin.sql` | Promotes one EXISTING account to reviewer: membership of `identity.admins` plus the `SYNAPTIX_ADMIN` role. Use it when you have deleted every user, or want a second reviewer | `delete from identity.admins where user_id = (...);` |

## Run order

1. Create the four accounts in the app, signing out between each:
   patient (personal health), medical (medical training), doctor
   (professional -> Doctor, with two documents uploaded), admin (personal
   health).
2. Edit the four `set_config` lines at the top of `seed-demo-phones.sql`.
3. Paste that file into the SQL Editor and run it. The query at the bottom
   reports one row per account.
4. Run `seed-board-fillers.sql` if you want a populated board.
5. Run `pre-presentation-check.sql` and read it.

## Making a reviewer on its own

`seed-demo-phones.sql` covers all four logins at once. If you only need an
admin account - you cleared the users, or you want a second reviewer - create
the account first (in the app, or Supabase -> Authentication -> Users -> Add
user with Auto Confirm User ticked), put its email at the top of
`make-admin.sql`, and run that instead. It writes the two things an admin
account consists of and nothing else.

## What the seed deliberately does not do

- It does not create accounts, set passwords or invent documents. Those are the
  person's own actions in the app, and a demo where the documents are fake is a
  demo that cannot answer a question about them.
- It does not touch an account whose address is left blank, and it never writes
  to an account that is not named at the top of the file.
- It does not pre-fill a new account. Sign up a fifth account and it is empty,
  because the app holds no seed data of its own.

## The one privilege note

A verification decision may only be written by role `service_role` - that is
`identity.reject_self_promotion()` doing its job, the same trigger that stops a
trainee promoting themselves from the app. The SQL Editor runs as `postgres`,
which is a member of `service_role` on a hosted project, so the seed raises the
role for exactly the two statements that need it and drops it again. If the
membership is missing, the file stops with a sentence telling you to approve the
accounts from the review desk instead of giving you a trigger error.

## What the fillers are, and are not

They are **not** real trainees. Every one of them:

- has an email under `@demo.invalid`, a domain that cannot receive mail by design
- is tagged `Demo_` in its handle, so a screenshot cannot pass it off as a real
  trainee's standing
- has no password and no phone, so none of them can sign in
- is one statement away from removal, and the cascade takes their training rows
  with them

Say so out loud if a panel asks. A board with labelled demo rows is honest; a
board quietly padded with invented names is not, and it is the kind of thing that
undoes the credibility of everything else on the screen.
