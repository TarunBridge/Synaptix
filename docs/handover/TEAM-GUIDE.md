# Synaptix: the whole app, in plain language

For the six of us presenting this. Read it once end to end - it takes about
40 minutes - then use it as a lookup. Every number here was read off the
repository, not remembered.

Written against v2.12.1.

---

## 1. The one-sentence version

Synaptix is an installed Android app that gives patients plain-language
understanding of their health data and gives medical trainees sensor-based
surgical skill training, on one codebase, one database and one set of
security controls.

If you only remember one phrase: **one platform, two experiences.**

---

## 2. The two personas

The role picked at signup decides everything afterwards.

| | Patient | Medical trainee |
|---|---|---|
| Tabs | Home, Tests, Calm, Profile | Home, Tests, **Train**, Profile |
| Colour | Softer teal | Clinical blue |
| Language | "worth discussing with your doctor" | metrics, Edge Score, cohort rank |
| Default action | Understand and settle | Measure and improve |
| Gated behind verification | nothing | professional features |

It is the same route (`/app/home`) and the same database. A single function,
`experienceOf(state)`, chooses which home screen renders.

**Why not two apps?** One auth system, one database, one compliance surface -
and a patient who later qualifies as a doctor keeps the same account.

---

## 3. Every feature, simplified

### Account creation
Twelve steps: intent, role, name and date of birth, email and phone,
password, emailed six-digit code, MFA choice, and for medical roles the
institution, registry body and a credential upload.

Two things worth knowing:
- The **account exists from the OTP step onward** - the code creates the
  Supabase user. Abandoning onboarding leaves a real user with role PATIENT.
- A password needs **12 characters** plus upper, lower, digit and symbol.
  Length is a floor, not one criterion among six. (An 11-character password
  used to slip through; fixed in v2.11.3.)

### Signing in
Email and password, then an authenticator code if the account has one. The
app asks **Supabase** whether a second factor is owed rather than trusting a
local flag, so the check cannot be bypassed by editing device storage.

### Password recovery
Email, six-digit code, authenticator check if enrolled, new password, all
other sessions revoked.

**Why a code and not a link:** a reset link points at the project's Site URL,
and this app loads from `https://localhost` inside a WebView. A link opens a
browser on localhost and dies. A link would need a registered domain plus
Android App Links.

### The health vault (Tests)
Lab panels with reference ranges, per-analyte detail, trends, breathing
records. The app reports **where a value sits**, never what it means. That
boundary is deliberate: interpreting results would make this a medical
device.

### The Neutralizer (Calm)
A guided symptom check that is explicitly not a diagnosis.

1. **Red-flag questions run first.** Anything serious routes straight to
   emergency advice - it never gets a reassuring message.
2. Reassurance is written to frame a consultation, never to conclude.
3. **A cooldown stops repeated checking.** This is the feature people ask
   about: compulsive symptom checking is the mechanism by which health
   anxiety worsens, so the app refuses to feed it. Most symptom checkers do
   the opposite.

Also in Calm: guided breathing, grounding, worry patterns, warning signs.

### Surgeon's Edge (Train)
Three drills that are genuinely different, not one loop with different
numbers:

| Drill | Mechanic | Weighted towards |
|---|---|---|
| Layered Resistance | A force pushes the cursor; hold against it | stability .40, control .30 |
| Suture Path | Follow a curved bezier through nodes in sequence | accuracy .45, consistency .30 |
| Tremor Hold | Hold a fixed point as the tolerance shrinks | stability .60, consistency .25 |

Flow: pick drill and difficulty, sensor check, **3-second calibration**,
brief, the run, the score.

- Calibration measures variation **in degrees**. A steady hand is about 0.5;
  a phone on a table is under 0.05; the pass mark is roughly 3.4.
- **Anti-cheat:** a phone left flat is detected because both the magnitude
  variance and the positional spread collapse. Flagged runs score zero.
- Difficulty changes four things: tilt sensitivity (16 degrees at Beginner
  down to 7 at Expert), hold duration, tolerance and node count.

### Scores and leaderboards
Skill breakdown, weekly change, and two boards: **Everyone** and **your
cohort**, plus your own standing when you are below the visible cut.

The important part: **the client cannot write a score.** The app posts what
the run did; a database trigger derives the Edge Score as the mean of the
last ten runs, clamped 0-1000. The server refuses a score outside 0-1000, a
run under 20 seconds, and more than 20 runs an hour.

Handles are chosen but constrained in the database: 3-24 characters, no
double spaces, nothing shaped like an email, a domain or a phone number, and
unique regardless of case. Default is pseudonymous, `Trainee_4821`.

### Professional verification
Declare, upload, triage, review, decide.

- The credential bucket is **write-only for applicants** - they can upload
  but never read back, so one applicant cannot see another's ID.
- Triage scores applications automatically against known institutions and
  registry bodies.
- The review desk is a **separate console** at `#/admin` with its own
  sign-in and no tab bar, because reviewing is a different job.
- Opening a document writes a `CREDENTIAL_VIEWED` audit row and the signed
  link expires in **two minutes**.
- **A reviewer cannot decide their own application.** The database refuses.
- **There is no admin password.** An admin is an ordinary account whose id is
  in `identity.admins`, a table no client session can write to.

### Reminders
One local notification a day, at a time you pick. No Firebase, no server, no
cost, works offline.

The message is chosen from real state: days since your last session, a live
streak, the gap to your personal best; or for patients, whether anything is
flagged and how long since you last used a calm tool. **No result value ever
appears in a notification** - that would put health data on a lock screen.

Tapping it opens the right tab, after sign-in if the session needs it.

### Accessibility
Day/night/auto, high contrast, four text sizes that scale layout as well as
words, three typefaces, bold text, 52px tap targets, extra line spacing, and
a live preview.

Tap targets matter here specifically: the trainee persona is a population
whose hand steadiness the app literally measures.

### Security settings
Password change, authenticator enrolment and removal, recovery codes, device
list, session revocation, full audit log, data export and consents, and
account erasure.

**Step-up:** before a sensitive operation the app re-authenticates with a
real TOTP code or password - not a local flag - valid for five minutes. A
stolen unlocked phone should not equal a full account takeover.

---

## 4. The security story, in six lines

Assume the client is hostile. Everything that matters is enforced in
PostgreSQL:

1. Row Level Security on every table - you read your rows and no others.
2. A self-declared role is capped at PENDING; a human decides the rest.
3. Edge Scores are derived by a trigger; no client can write one.
4. A reviewer cannot approve themselves.
5. The audit log has no update or delete policy for anyone, including the
   owner. That is what makes it worth having.
6. `identity`, `health` and `training` are separate schemas with no join
   path exposed to the client.

Backed by **50 adversarial tests** against real PostgreSQL 17. Each one
performs an attack and passes only when the attack fails.

Run them: `npm run test:db`

---

## 5. The numbers

| | |
|---|---|
| App code | 14,667 lines TypeScript, TSX and CSS |
| Database | 3,181 lines SQL across 10 migrations |
| Screens | 16 screen files, ~50 routes |
| Security tests | 50 adversarial assertions, all passing |
| Dependencies | 0 npm vulnerabilities |
| Stack | React 19, TypeScript, Vite 8, Capacitor 7, Supabase PostgreSQL 17 |
| App id | `za.co.synaptix.app` (`.debug` suffix on debug builds) |

---

## 6. Questions you will be asked

**"Is this a website?"**
No. Capacitor packages the compiled bundle inside the APK; a WebView loads it
from local files. Nothing is fetched over the network to render the UI. The
`https://localhost` origin exists because WebCrypto and the motion sensors
refuse to run outside a secure context.

**"Could someone cheat the leaderboard?"**
They could post a plausible score they did not earn, because the phone holds
the gyroscope and the server cannot re-derive a run from a summary. We
constrain it rather than pretend otherwise: scores outside 0-1000 refused,
runs under 20 seconds refused, 20 runs an hour maximum, and the score is the
mean of the last ten so a single perfect run means little. That limitation is
documented, not hidden.

**"Is it a medical device?"**
No, and the design works to stay that way. It reports where a value sits
against a reference range and never interprets it; the symptom check routes
red flags to emergency advice rather than reassurance; everything is framed
for a consultation.

**"What about POPIA / data protection?"**
Separate schemas with no client-visible join path, row level security
everywhere, an append-only audit trail, credential documents in a private
bucket with two-minute signed URLs and audited access, account erasure that
cascades, and consents recorded in the app.

**"Why no iPhone version?"**
Building for iOS needs macOS and Xcode, which we do not have. The iOS project
was removed rather than left as scaffolding that could never compile.

**"Why no passkeys?"**
WebAuthn binds a credential to a registered domain. The app runs from
localhost inside a WebView, so there is no domain to bind to. A native app
would face the same requirement.

**"What was the hardest part?"**
Native hardware, not the interface. The gyroscope, the notification channel,
the splash icon mask and the Gradle build each cost more than any screen -
and each failed *silently* first, which is far harder than a crash. The worst
was a Gradle task that deleted its own build directory mid-build; it took six
wrong theories to find.

**"What would you do next?"**
A verified sending domain so email comes from the project rather than a
personal Gmail; SMS codes; an iOS build; and an institution lookup so cohorts
stay consistent.

---

## 7. Who presents what

A suggested split for six people in a 10-minute slot. Everyone should be able
to answer anything, but each person leads one part.

| Person | Slides | Owns the questions on |
|---|---|---|
| 1 | 1-2, title and problem | The concept, the two audiences, why one platform |
| 2 | 3-4, personas and patient side | The persona split, the Neutralizer, the cooldown |
| 3 | 5, Surgeon's Edge + live demo | Sensors, calibration, scoring, anti-cheat |
| 4 | 6, security | RLS, role capping, the adversarial suite |
| 5 | 7-8, verification and build | The review desk, the stack, migrations |
| 6 | 9-10, accessibility and close | Accessibility, scope decisions, next steps |

Rehearse once with a timer. The deck is built for about 9 minutes 30, which
leaves time for questions in a 10-minute slot. Speaker notes are in the
PowerPoint - open the Notes pane.

---

## 8. Demo script

Five minutes, in this order, on a real phone:

1. **Launch** - teal neuron splash, then the wordmark. Shows it is installed.
2. **Sign in** - password, then the authenticator code. Real MFA.
3. **Patient home** - the calm framing of results.
4. **Calm -> Neutralizer** - show the red-flag gate, then the cooldown.
5. **Switch to trainee** - Profile, experience, step-up prompt.
6. **Train -> Tremor Hold** - calibrate, run 20 seconds, show the score.
   Then put the phone flat on the table and run it again: it scores zero.
7. **Leaderboard** - Everyone and cohort tabs.
8. **`#/admin`** - the review desk with a pending applicant.
9. **Accessibility** - set text to Largest and High contrast live.

Have a second account already pending verification before you start, or step
8 shows an empty queue.
