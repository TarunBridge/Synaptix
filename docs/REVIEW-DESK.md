# Review desk (v2.5.0)

Verification used to be decided on the applicant's own Profile screen, which
meant a trainee could press "professional verified" and promote themselves. That
was the most serious authorisation defect in the prototype, and it contradicted
section 3 of the blueprint: a medical role is **concluded by the system**, never
asserted by the account holder.

Migration `0004` capped self-declaration at `PENDING`. This adds the other half
- somebody who is not the applicant, making an audited decision.

---

## Setup

### 1. Run migration 0005

SQL Editor -> New query -> paste all of
`supabase/migrations/0005_admin_review.sql` -> Run.

### 2. Grant the first reviewer

Nothing grants review rights automatically. The bootstrap is deliberately manual
and run from the dashboard:

```sql
insert into identity.admins (user_id, note)
select id, 'bootstrap: first reviewer'
from auth.users where email = 'tarunbridge@gmail.com'
on conflict (user_id) do nothing;
```

Confirm:

```sql
select u.email, a.granted_at
from identity.admins a join auth.users u on u.id = a.user_id;
```

### 3. Rebuild

```powershell
npm install
npm run sync:web
```

Android Studio -> Clean -> Run. The admin check runs at sign-in, so an existing
session needs a sign-out and back in before the tab appears.

---

## What the desk does

A **Review** tab, visible only to desk members:

- Count of applications awaiting a decision
- The queue, with open cases sorted to the top
- Per applicant: claimed role, institution, registry body, date of birth,
  document count, current status
- Decisions: begin review, request more information, reject, or verify - each
  with a note recorded against it
- Full decision history per applicant

Students resolve to `INSTITUTION_VERIFIED`, qualified professionals to
`PROFESSIONAL_VERIFIED`. The approve button relabels itself accordingly.

---

## Design decision: why authority is a separate table

`identity.role` already has a `SYNAPTIX_ADMIN` value and using it would have
been less work. I deliberately did not.

`role` lives in `identity.assurance`, which the account holder can influence
through `declare_role()`. Migration `0004` blocks the specific `SYNAPTIX_ADMIN`
claim, but basing authority on a field the subject can touch **at all** is the
wrong foundation: one missed edge case turns into privilege escalation.

Membership of `identity.admins` has **no client write policy**, so it can only
be granted by `service_role` from the dashboard. There is no code path from the
app to that table.

`decide_review()` additionally refuses **self-review**, so an administrator who
has their own professional claim must have it judged by someone else. That is
separation of duties.

---

## Verification

Tested as the `authenticated` role against PostgreSQL 17. An earlier run of this
suite was invalid because it executed as superuser, which bypasses RLS entirely
and made two attacks appear to succeed.

| Attack by the applicant | Result |
|---|---|
| Approve self via `decide_review` | BLOCKED - not a reviewer |
| Direct `UPDATE` assurance to verified | BLOCKED - 0 rows |
| Forge the `synaptix.reviewing` flag | BLOCKED - 0 rows |
| Forge flag + set `identity_verified` | BLOCKED - 0 rows |
| Insert self into `identity.admins` | BLOCKED - RLS |
| Claim `SYNAPTIX_ADMIN` via `declare_role` | BLOCKED - downgraded to PATIENT |
| Review another user as a non-admin | BLOCKED - not a reviewer |
| Set own `verified_at` on professional | BLOCKED - RLS |

The positive path also holds: a reviewer reads the queue, approves, the status
flips with a 365-day expiry, and a `review_events` row names the deciding
reviewer.

All eight cases are permanent tests in `supabase/tests/adversarial.sql`, so a
future change that reopens the hole fails the suite.

---

## Demo sequence

1. Sign up as a trainee nurse. Profile shows **no approve buttons**, only
   "Decided by the review desk".
2. Sign in as the reviewer. The application is in the queue.
3. Approve it with a note.
4. Back on the trainee account, the status is verified and the previously locked
   features open.

The point to make: step 3 could not have been performed by the trainee even by
editing the app, because the database refuses it. The table above is the
evidence.

---

## Known limitations

**The route is always mounted.** `/app/admin` can be reached by typing the URL.
This is intentional - every read is RLS-scoped, so a non-reviewer sees an empty
queue and every decision is refused server-side. Hiding the route would be
security theatre; refusing the data is the actual control.

**Documents are metadata only.** `document_count` is real, but the files are not
yet stored or viewable. Credential storage needs a bucket, a KMS key and a
retention period agreed with legal. The desk currently judges the submitted
form, not the evidence, and the amber note on the screen says so.

## What an approval unlocks

Verifying a doctor is not a label. Migration `0015` gives a verified `DOCTOR`
account the supervisor view in the app: the cohort's recent training runs (a
pseudonymous handle, a drill, five metrics, a timestamp) and a short coaching
note against any one of them. The trainee reads that note on their own Scores
screen, with the supervisor's handle attached and no name.

Four conditions, checked in the database rather than on the screen:

- the role must be `DOCTOR` (`training.is_supervisor()`)
- the status must be `PROFESSIONAL_VERIFIED` or `INSTITUTION_VERIFIED`
- a supervisor cannot note their own run
- forty notes an hour, and every note is written to the audit log

The supervisor view carries no health data at all. It cannot: the training
domain has no foreign key to health, and the projection returns handles and
session ids. If somebody asks whether a doctor can see a patient's blood work
because they are verified, the answer is no, and the schema is the reason.

For the demo this gives the desk a decision with a visible consequence: approve
the doctor, hand them the phone, and the card that told them to wait is now a
list.
