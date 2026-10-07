# Leaderboards

Made real in v2.12.0. Before that the board was `COHORT`, a hard-coded array
of six invented trainees in `src/lib/training.ts`, merged with the local
score - so every trainee saw the same six names and a fictional position
among them. No training session had ever reached the server either: runs
lived in localStorage, and a reinstall erased the lot.

The database side had existed since 0001 and was already covered by the
adversarial suite. Nothing was wired to it.

## The score is derived, never asserted

`training.sessions` takes what the run DID. A trigger recomputes
`edge_score` as the rolling mean of the last ten sessions, clamped to
0..1000, and `training.identities` has no update policy, so a client cannot
write a score at all. The adversarial suite proves it: a direct
`update training.identities set edge_score = 1000` changes nothing.

The score inside the payload is still self-reported, and on a sensor game it
has to be - the phone holds the gyroscope and the server cannot re-derive a
run from a summary. The aim is therefore not to make cheating impossible but
to make it cost the same as training:

| Limit | Value | Why |
|---|---|---|
| Range | 0..1000, refused | A single `{"score": 99999}` used to reach the trigger, which clamps to 1000 - one request, top of the board |
| Duration | 20 seconds minimum | A real drill runs for minutes |
| Rate | 20 sessions an hour | The score is the mean of ten, so topping the board now takes ten genuine maximum runs and half an hour, not ten requests in a second |

## Handles

0001 constrained handles to `^Trainee_[0-9]{4}$` while the app offered a
free-form display name, so the first real insert would have failed. Chosen
names won, and the rules the client already applied moved INTO the database,
because a client-side rule is a suggestion:

- 3 to 24 characters, letters, digits, space and `. _ ' -`
- no double, leading or trailing spaces
- nothing shaped like an email address, a domain or a phone number
- unique on `lower(handle)`, so two people cannot both be "Tarun"

The default stays pseudonymous (`Trainee_4821`). Choosing a name is a
deliberate act, so the private default can never become public by accident.

Uniqueness deliberately is NOT checked in the client any more. It used to
compare against the invented demo cohort, which meant a real trainee could
be refused a name for clashing with a fictional one, while two real trainees
could both take the same name.

## Ranking happens on the server

RLS stops a client reading anyone else's row - correctly - so the ordering
cannot be done in the app. `public.leaderboard_rpc(scope, limit)` is
SECURITY DEFINER and returns rank, handle, edge_score and is_you. No
`user_id`, ever: that is what keeps the board from becoming a join path from
the training domain into identity or health, which is the reason training
has its own schema.

Two scopes. GLOBAL is everyone; COHORT matches on `training.identities
.cohort`, filled from the professional record's institution when the trainee
is verified. Nobody appears until they have actually trained - a board padded
with zeroes tells a new user their cohort is dead.

`public.my_training_standing()` returns the caller's own rank even when they
are below the visible cut, which is most of the time on a real board.

## When a run is submitted

On completion, not on sign-up: most accounts never train. The call is fire
and forget - the run is already saved on the device and the completion
screen is already up, so a trainee on a bad connection is not shown a sync
error for a drill they finished correctly. The next completed run retries.

The Edge Score the server returns replaces the local one, so the number on
the board and the number in Scores cannot drift apart.

## Still open

- Cohorts are free text taken from the institution field. Two spellings of
  one university are two cohorts. A `known_institutions` lookup already
  exists for the review desk and should become the source.
- No anti-collusion: a cohort of friends could agree to post maximum scores.
  Detecting that needs the per-sample telemetry, which is captured in the
  payload but never analysed.
