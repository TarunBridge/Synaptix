# The demo order flow

The run of show for the presentation: twelve beats, four logins, two devices
minimum, thirty-five minutes on the clock inside an hour. Each beat lists the
exact taps, one line to say, and what to do if it stalls.

The PDF built from this page is `Synaptix-demo-order-flow.pdf`, which is the copy
to actually hold. `docs/DEMO-ACCOUNTS.md` covers what each login contains and
how it was seeded; this covers the order to show them in.

Version this was written against: v2.13.1, migrations 0001 to 0015.

## The shape

| # | Beat | Who | Phone | Min |
| --- | --- | --- | --- | --- |
| 0 | Pre-flight | Neolen | all | 15 before |
| 1 | Open, one sentence, then stop talking | Tarun | A | 1 |
| 2 | A brand new account is empty | Emily | A | 3 |
| 3 | The vault: a result in plain language | Adrian | A | 4 |
| 4 | Calm: reassurance, then the refusal | Adeel | A | 6 |
| 5 | The drill: sensors to score | Tarun | B | 6 |
| 6 | Where the number comes from | Shiven | B | 3 |
| 7 | The desk approves a doctor | Rivaan | C | 5 |
| 8 | The doctor's view, now unlocked | Tarun | D | 4 |
| 9 | The note lands on the trainee | Shiven | B | 2 |
| 10 | Two sentences to close | Tarun | A | 1 |

Thirty-five minutes of demo leaves about twenty for questions, which is where
the marks are.

## Why this order

The order is not a list of features, it is a chain of dependencies. Beat 2
proves the app holds no data of its own, so beat 3 has to come after it: the
results in beat 3 mean something only because the empty account in beat 2 showed
there is nothing built in. Beat 7 creates the verification that beat 8 consumes,
and beat 9 shows the consequence of beat 8. Reordering them turns evidence into
a tour.

## The four phones

Four phones is the clean version: one login each, already signed in, nothing
typed on stage. Three works if the doctor and the medical student share one.
Two works with three sign-ins, and a sign-in is itself a privacy beat.

| Phone | Signed in as | Beats |
| --- | --- | --- |
| A | Patient, and signed out for beat 2 | 1, 2, 3, 4 |
| B | Medical student | 5, 6, 9 |
| C | Signed out, on the staff door | 7 |
| D | Doctor, not yet verified | 8 |

## The three sentences, if it collapses

1. The app cannot grant privilege, because the database will not accept it.
2. The client holds no data of its own, so a new account is empty and every
   number on screen was derived by Postgres.
3. Health and training are separate domains with no join, so a doctor can
   supervise a trainee and still cannot open a patient's blood work.

Those three answer most of the rubric even if the wifi fails.

## Before the first beat

Neolen, fifteen minutes early, away from the audience:

1. `0015_supervisor_view.sql` applied.
2. `seed-demo-phones.sql` run, one row per account, doctor `PENDING`.
3. `seed-board-fillers.sql` run, twelve rows under `@demo.invalid`.
4. `pre-presentation-check.sql` printing `READY` on every line.
6. Every phone on the same wifi, brightness up, auto-lock off, notification
   pop-ups off.
7. An empty spare account in reserve, in case the live signup code does not
   arrive.

## What to do when it stalls

| Symptom | Do this |
| --- | --- |
| An account opens empty that should not be | It was not seeded. Say so and switch phones. Do not seed it live. |
| The desk will not let the reviewer in | They are not in `identity.admins`. Move to the refusal beat, which needs no sign-in, and approve afterwards. |
| The supervisor card stays locked | Sign out and back in; the status is re-read on sign-in. |
| The leaderboard is empty | Fillers were not run, or the account is unverified. Show Scores instead. |
| The drill will not score | No gyroscope, or the run was under twenty seconds. Take the questions on the patient phone. |
| The email code never arrives | Skip live signup; use the empty reserve account. |

Run the whole thing twice, in order, on the real phones, on the real wifi. The
failures that ruin a demo are rarely in the code: they are a card that needs
refreshing, a document that will not open, or somebody holding a phone that is
signed in as the wrong person.
