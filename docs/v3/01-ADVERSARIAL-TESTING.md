# Adversarial testing

52 assertions, all passing:

```
./supabase/tests/run.sh
```

Needs `postgresql-17`. Builds a throwaway cluster in `/tmp`, applies a shim
standing in for `auth.users` and `auth.uid()`, runs the migrations, runs the
suites, deletes the cluster. Touches no real project.

---

## What it found

Writing the suite was worth it before it ever ran green. Two real
vulnerabilities in my own schema, and two tests that lied.

### 1. Anyone could award themselves a perfect Edge Score

```sql
update training.identities set edge_score = 1000;
--   edge_score is now 1000  <-- started at 610
```

The policy read `for update ... using (user_id = auth.uid())`, which is correct
for a profile and catastrophic for a competitive score. Exactly the same
mistake as the localStorage promotion this whole migration exists to fix: **a
score is something the system concludes, not something the user asserts.**

There is now no user-writable path to `edge_score` at all. It is derived from
submitted sessions by a trigger and clamped to 0..1000.

Stated plainly, because it matters: session payloads are still client-supplied,
so a determined user can POST fabricated sessions. Deriving the score closes the
one-line cheat. It does not make the leaderboard trustworthy — that needs
server-side scoring from raw telemetry, which is a product decision.

### 2. The app could not write its own audit trail

```
ERROR: new row violates row-level security policy for table "events"
```

`audit.events` had a SELECT policy and no INSERT policy, so the application was
locked out of its own log. The naive fix — add an INSERT policy — is worse than
the bug, because a policy permissive enough for the app to log its own events is
permissive enough to **forge someone else's history**.

Writes now go through `app.audit_record()`, a SECURITY DEFINER function that
pins `user_id` to `auth.uid()`. Direct INSERT is not granted. Both properties
are asserted.

### 3 and 4. Two tests that passed for the wrong reason

Worse than a failing test, because they are green.

**Cross-tenant write.** The probe was `insert ... select subject_id from
health.subjects where user_id = victim`. The inner SELECT was itself
RLS-filtered, so it inserted zero rows, raised nothing, and reported "allowed"
— proving nothing about writes. Fixed by capturing the victim's real
`subject_id` before dropping privileges and handing it to the attacker, which
is the only version of the test that means anything.

**Duplicate handle.** It reused the attacker's `user_id`, so it tripped
`identities_user_id_key` and never reached the handle constraint. The pass
message now reads `identities_handle_key`, which is the one being tested.

The lesson generalises: **assert on observed state, not on statements failing to
throw.** A filtered SELECT returns zero rows rather than erroring, so
`assert_denied` is the wrong tool for reads.

---

## Your checklist, mapped

### Authentication attacks

| Test | Where it lives | Status |
|---|---|---|
| Wrong password 100 times | Supabase Auth | Built in — 30/hour per IP, exponential backoff. Verify, don't rebuild. |
| OTP brute force | Supabase Auth | Built in. Your UI already models 5 attempts / 3 resends. |
| Expired OTP | Supabase Auth | Server-side TTL. UI copy exists. |
| Reused OTP | Supabase Auth | Single-use server-side. |
| Simultaneous logins | Needs client work | Multiple sessions are legitimate. Test that revoke kills the others. |
| Session expiration | Needs client work | JWT expiry is Supabase's; idle timeout is yours. |
| Token manipulation | Supabase Auth | JWT is signed; a tampered token fails verification. **Worth demonstrating**: edit a claim, watch the API reject it. |
| Account takeover | Mixed | Covered by MFA + step-up. Test that changing email requires re-auth. |
| Password reset abuse | Supabase Auth | Rate-limited; tokens are single-use and short-lived. |

**The honest framing for a write-up:** most of these are Supabase's job, and
rebuilding them would be worse than using them. The valuable work is
*demonstrating* they hold — a script that fires 100 bad passwords and shows the
429 is more convincing than a claim, and takes an afternoon.

The one genuinely yours is **token manipulation**, because it proves the client
cannot lie about `app_role` or `app_verification`. Those claims come from the
custom access token hook, are signed, and RLS reads the database rather than the
claim. Worth showing.

### Database

| Test | Status |
|---|---|
| Malformed data | **Covered** — 7 assertions on constraints |
| Duplicate records | **Covered** — unique constraints, handle collisions |
| SQL injection | **Covered** — literal and jsonb payload; stored verbatim, tables intact |
| Huge payloads | **Covered** — 64 KiB jsonb cap, 10 MB document cap |
| Concurrent writes | **Not yet** — see below |
| Deleted records | **Covered** — cascade to health and training verified |
| Corrupted relationships | **Covered** — orphan FKs rejected |
| Unauthorized API requests | **Covered** — 11 cross-tenant and escalation assertions |

**Concurrent writes** is the real gap. Two devices editing the same profile is
currently last-write-wins with no detection. The fix is a `version` column and
an optimistic-concurrency check, so a stale write is rejected rather than
silently discarding the other device's change. Worth doing before the client
adapter, because the adapter has to surface the conflict.

### Infrastructure

Every item here is about **the client**, and the client currently has no network
layer at all — everything is `localStorage`, which never fails. These cannot be
tested until the adapter exists, and the adapter should be *designed* for them:

| Test | What the adapter needs |
|---|---|
| Database unavailable | Cached reads, a clear degraded state, no silent data loss |
| Auth unavailable | Existing session keeps working until expiry |
| Network interruption | Queue writes, replay on reconnect |
| API timeout | Explicit timeouts, not indefinite spinners |
| Duplicate requests | **Idempotency keys** — the important one |
| Failed transactions | Roll back locally so the UI matches the server |
| Partially completed operations | Same, plus a resume path for onboarding |

**Idempotency deserves emphasis.** On a South African mobile connection, a
request that times out has often succeeded. Without an idempotency key, a retry
enrols a second MFA factor or submits a duplicate credential document. This is
the single most valuable resilience feature on the list and the one most often
skipped.

Testing this is easy once the adapter exists: a fault-injecting fetch wrapper
that fails a configurable percentage of requests, times out, or returns 500. It
belongs in the adapter from day one, not bolted on.

---

## What is missing from the list

Three things that matter more for a health app than several items above.

**Signed URL leakage.** Credential documents are the most sensitive objects in
the system. The row-level policy is tested; the *storage* policy is not, because
Supabase Storage does not exist yet. Test that a signed URL expires, that it
cannot be re-used after expiry, and that every issue writes an audit entry.

**The `SECURITY DEFINER` functions are the new attack surface.** `app.audit_record`,
`training.recompute_edge_score` and `identity.handle_new_user` all run with
elevated privileges and bypass RLS by design. They each pin their identity from
`auth.uid()` and set an empty `search_path`, but they are now the most valuable
thing to attack in the schema. Any new definer function needs a test in the same
commit.

**POPIA data-subject rights.** Export and deletion are UI buttons today. Under
POPIA they are legal obligations with deadlines. Deletion in particular is
harder than it looks: `on delete cascade` removes health and training data, but
the audit trail is append-only and deliberately survives. That tension —
erasure versus an immutable log — is a genuinely interesting thing to write
about, and "we thought about it and here is the reasoning" beats either extreme.

---

## Suggested order

1. **Concurrency**: add `version` to `identity.profiles`, assert a stale write
   is rejected. Small, closes the last database gap.
2. **Client adapter with idempotency and fault injection built in.** Do not
   write the happy path first and retrofit resilience.
3. **A rate-limit demonstration script** once Supabase exists — 100 bad
   passwords, 20 OTP guesses, capture the 429s.
4. **Token manipulation demo** — tamper with a claim, show the rejection.
5. Storage policies when credential upload becomes real.

Steps 1 and 2 are the ones that need doing properly. Steps 3 and 4 are an
afternoon each and produce the most convincing evidence for a write-up.
