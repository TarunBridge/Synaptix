# The demo accounts

Four logins, one app, one database. Three of them use the phone app and the
fourth opens the review desk. Everything they show is either entered by the
person during signup or written against that named account by a script, and a
new account signed up afterwards is empty.

That last sentence is the whole point of this page, so it is worth saying why:
the app used to fall back to `seedHealth()` and `seedTraining()` whenever the
local store was empty, which meant a brand new account - and an account created
straight after a deletion - opened on lab results and training runs nobody had
entered. Those two fallbacks are gone. The client holds no data of its own; the
vault comes from `health.lab_panels` against the account's own subject id, the
board comes from `training.sessions`, and if nothing has been written there the
screens are empty because they are telling the truth.

Version this was written against: v2.13.1, migrations 0001 to 0015.

---

## The four logins

| Login | Role at signup | What it shows | Prefilled by |
| --- | --- | --- | --- |
| Patient | Personal health | Health vault: three lab panels over three months, three breathing recordings, one symptom check-in, trends and plain-language explanations. Calm tab and the Neutralizer. No training tab. | `seed-demo-phones.sql` |
| Medical | Medical training | Surgical training: ten runs climbing from about 620 to 880, Edge Score, score breakdown, leaderboard with a real row. Verified, so the drills and the board are unlocked. | `seed-demo-phones.sql` |
| Doctor | Professional, category Doctor | The same drills, plus the **Supervisor** card: the cohort's recent runs by handle, and a coaching note against any one of them. Starts **PENDING**, so the desk has a real decision to make. | `seed-demo-phones.sql` |
| Admin | Personal health | Nothing in the app. Signs in and lands on the review desk at `#/admin`: queue, statistics, triage, decisions. | `seed-demo-phones.sql` |

The doctor and the medical account are deliberately in different states. The
medical account arrives verified so nothing blocks the training demo; the doctor
arrives pending so that approving them is a live action rather than a claim.

---

## Before the demo

### 1. Create the four accounts in the app

Sign up on the phone, one at a time, signing out between each. The app is the
only thing that sets a password, and the desk is a separate sign-in, so the
fourth account is created the same way as the others.

- **Patient** - choose *Personal health*.
- **Medical** - choose *Medical training*. Any institution; the seed sets the
  cohort to UKZN.
- **Doctor** - choose *Professional*, then category *Doctor*. Upload an ID and a
  second document here: the desk displays how many documents it can open, and a
  doctor's application with zero documents is a weaker demo. Do not expect to
  be verified - that is what the demo does.
- **Admin** - choose *Personal health*. The role is set by the seed, not at
  signup, so this choice does not matter.

Put the four addresses in the four lines at the top of
`supabase/demo/seed-demo-phones.sql`.

### 2. Run the seed

SQL Editor -> paste all of `supabase/demo/seed-demo-phones.sql` -> Run. The
query at the bottom prints one row per account: role, verification status,
whether they are on the desk, how many training runs, the Edge Score and how
many lab panels.

Expected result:

```
email                role            verification_status     desk  runs  edge  panels
patient@...          PATIENT         UNVERIFIED              f     0     0     3
medical@...          MEDICAL_STUDENT INSTITUTION_VERIFIED    f     10    840   0
doctor@...           DOCTOR          PENDING                 f     6     586   0
admin@...            SYNAPTIX_ADMIN  UNVERIFIED              t     0     0     0
```

If a row says `role PATIENT` for the medical or doctor address, the seed still
corrected it - it writes the role as well as the status, so the demo does not
depend on which option was tapped at signup.

### 3. Optionally fill the board

`supabase/demo/seed-board-fillers.sql` adds twelve labelled rows
(`Demo_Mokoena` to `Demo_Jansen`, emails under `@demo.invalid`) so the
leaderboard is not a list of one. Say out loud that they are fillers. A board
with labelled demo rows is honest; a board quietly padded is not.

They come out in one statement:

```sql
delete from auth.users where email like '%@demo.invalid';
```

### 4. Check it

`supabase/demo/pre-presentation-check.sql` prints `READY`, `CHECK` or `PROBLEM`
for each thing that has to be true, including whether a doctor application is
actually waiting to be approved. Run it an hour before, and again ten minutes
before if anything was changed.

---

## The order to demo it in

1. **Patient** - vault, lab result in plain language, a flagged iron study, the
   Neutralizer with the red-flag gate.
2. **Medical** - a drill, the score breakdown, the leaderboard that the score
   moved.
3. **Admin** - the queue, the triage signal, open the doctor's documents, then
   **verify** the doctor. This writes a real decision to
   `identity.review_events` and the audit log, against the reviewer's account.
4. **Doctor** - same phone or the second one, sign in. The Supervisor card is now
   live. Open a recent run, press **Suggest wording**, edit it, send.
5. **Medical** - sign back in and open **Scores**. The note is on the trainee's
   own screen, with the supervisor's handle on it and no name.

Step 5 is the one that lands, because it is the same note travelling from one
account to another through the database, with the privacy answer built in: the
supervisor saw a handle and five metrics, never a name and never a health record.

If timing is tight, steps 1 and 2 are the ones to keep and 3 to 5 are the
discretionary half.

---

## Why a new account is empty, and stays empty

- `src/lib/auth/backend.ts` writes `health: { labs: [], breathing: [], symptoms: [] }`
  and an empty training history for a new account. There is no seed fallback.
- It also clears both when the signed-in user id changes, so signing out and in
  as somebody else on the same phone does not carry the first account's data
  across. That was a real fault: a second account inherited the first one's
  symptom check-ins.
- `app.onboarded()` gates every health and training policy (migration 0013), so
  an account that left signup halfway reads nothing at all.
- The demo content arrives from `supabase/demo/`, run by hand against named
  addresses. Nothing in the client can write to another account.

To prove it during the demo: sign up a fifth account with a throwaway address
and open it. Empty vault, empty board, zero Edge Score. That is the honest
answer to "is this real data or made up?"

---

## Between demos, or after a rehearsal

- Re-run `seed-demo-phones.sql`. It resets the doctor to `PENDING`, so the
  approval can be demonstrated again. Every insert is idempotent.
- To remove the fillers: `delete from auth.users where email like '%@demo.invalid';`
- To start completely clean: delete all four accounts in the app
  (Profile -> Data and privacy -> delete account), which cascades through every
  schema, then create them again and re-run the seed. `identity.admins` is not
  cascaded by account deletion, so check it afterwards:

```sql
select u.email, a.granted_at
  from identity.admins a join auth.users u on u.id = a.user_id;
```

---

## If something is empty on the day

| Symptom | Cause | Fix |
| --- | --- | --- |
| Doctor sees no Supervisor card | The seed was run before the doctor finished signing up, or the account is not `DOCTOR` | Re-run the seed; it corrects the role |
| Supervisor card says not available yet | Not approved yet - which is correct before step 3 | Approve from the desk, then reopen the app |
| Desk opens and refuses | The account is not in `identity.admins` | Re-run the seed, or run `supabase/demo/make-admin.sql` with that account's email |
| App opens on a trainee home for the admin | The assurance role was not updated - the elevated block in part 2 of the seed did not run | Read the notice it printed; approve from the desk instead, or run part 2 as `service_role` |
| Medical account cannot see the board | Verified status missing, or nobody has a score above zero | Re-run the seed, then the fillers |
| Everything is empty for all four | The seed matched no accounts - the addresses at the top of the file are not the ones signed up | Fix the addresses, re-run |
