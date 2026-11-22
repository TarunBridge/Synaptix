# Synaptix

**Version 2.13.1** - an installed Android app with real Supabase authentication,
authenticator-app MFA, a role model enforced by the database rather than the
client, a professional verification desk, three sensor-driven training drills
scored on the server, live leaderboards, daily reminders and a full
accessibility layer.

A working mobile app built to the blueprint: **one platform, two experiences.**

Shared authentication, data infrastructure and compliance controls - with navigation,
terminology, visual hierarchy and default actions that adapt to the user's declared
persona.

| | |
| --- | --- |
| Patient | Health vault in plain language, and calm tools that refuse to feed health anxiety |
| Medical trainee | Surgeon's Edge: gyroscope-driven drills, an Edge Score the server derives, cohort leaderboards |
| Enforced where it counts | Row Level Security on every table, roles capped at PENDING until a human verifies, scores no client can write, an append-only audit trail |
| Proven | 50 adversarial database tests, each an attack that must fail - `npm run test:db` |

Full release history in **[CHANGELOG.md](CHANGELOG.md)**. The version above is
the one in `package.json` and `src/lib/version.ts`; the app shows it at the
bottom of Profile.

```bash
npm install
npm run build                # compile the bundle
npm run sync:web             # build and copy the bundle into the Android project
npm run apk                  # installable Android APK
npm run test:db              # RLS and privilege-escalation suite
```

Then open `android/` in Android Studio and Run. Gradle JDK must be **21**.

## Stack

React 19 · TypeScript · Vite 8 · Capacitor 7 · Supabase (PostgreSQL 17, GoTrue,
Row Level Security) · Resend SMTP. Full detail in
**[docs/TECH-STACK.md](docs/TECH-STACK.md)**.

**Android only.** An installed app, not a website: Capacitor packages the
compiled bundle inside the APK and a WebView loads it from local files. The
`ios/` project was removed in v2.7.2 - building it needs macOS and Xcode - and
the PWA install path went in v2.10.4, so there is one target and one way to
get the app onto a phone.

## Documentation

| | |
| --- | --- |
| **[CHANGELOG.md](CHANGELOG.md)** | Every tagged release, generated from the Git history |
| **[docs/TECH-STACK.md](docs/TECH-STACK.md)** | Every technology used, and what was deliberately avoided |
| **[docs/GIT-WORKFLOW.md](docs/GIT-WORKFLOW.md)** | Branching model, commit style, release procedure |
| **[docs/REVIEW-DESK.md](docs/REVIEW-DESK.md)** | Admin verification desk, and why applicants cannot self-approve |
| **[docs/PASSWORD-RECOVERY.md](docs/PASSWORD-RECOVERY.md)** | Recovery by emailed code, why a link cannot work, and the SMTP delivery limit |
| **[docs/TESTER-SETUP.md](docs/TESTER-SETUP.md)** | Putting the APK on other people's phones with working email, MFA and admin access |
| **[docs/NOTIFICATIONS.md](docs/NOTIFICATIONS.md)** | Daily reminders: why local rather than push, what each persona is sent, and the FCM seam |
| **[docs/LEADERBOARDS.md](docs/LEADERBOARDS.md)** | Real boards: server-derived Edge Score, chosen handles, and what stops a client inventing a score |
| **[docs/handover/TEAM-GUIDE.md](docs/handover/TEAM-GUIDE.md)** | Every feature in plain language, the questions we expect, and the demo script |
| **[docs/handover/code-tour.html](docs/handover/code-tour.html)** | Screen by screen: the file behind it, what it calls, and the trap in it. Open in a browser |
| **[docs/handover/LEARNING-PLAN.md](docs/handover/LEARNING-PLAN.md)** | Three weeks to get five more people fluent in this codebase |
| **docs/handover/Synaptix-presentation.pptx** | Ten slides, about 9 minutes 30, with speaker notes and timings |
| [docs/UPDATING.md](docs/UPDATING.md) | Applying a new build without destroying `.git` |
| **[docs/v3](docs/v3/)** | Auth plan, adversarial testing, AI plan |
| [docs/v2](docs/v2/) | Design system, navigation, asset pipeline, screens, content and security |
| [docs/v1](docs/v1/) | The dark prototype. Architecture, data domains, RBAC, safety gate and training engine still describe the current build accurately. |
| [BUILD.md](BUILD.md) | Compiling and installing, with troubleshooting |

## Backend

The client holds only the Supabase **anon** key (`src/lib/auth/config.ts`). That
key is a public identifier, not a secret: every table is guarded by Row Level
Security, so authorisation is enforced by the database on every query regardless
of what the client asks for. The `service_role` key appears nowhere in this
repository.

Schema lives in `supabase/migrations/`, applied in order:

| Migration | Purpose |
| --- | --- |
| `0001_domains_and_rls.sql` | Five schemas, enums, tables, RLS policies, audit, JWT claims hook |
| `0002_seed_assurance.sql` | Neutralised. Its trigger cast text into enum columns and aborted every signup with `42804`, surfacing as a bare 500 *"Database error saving new user"*. Kept as a no-op so the sequence stays contiguous. |
| `0003_defensive_provision.sql` | Fail-safe user provisioning with explicit enum casts and guarded steps |
| `0004_role_on_signup.sql` | Self-declared role, capped at `PENDING`; professional-record insert policy |
| `0005_admin_review.sql` | Review desk: `identity.admins` allow-list, audited `decide_review()`, and removal of self-approval |
| `0006_review_automation.sql` | Triage scoring against known institutions and registry bodies, desk statistics, bulk decisions that refuse bulk verification |
| `0007_credential_storage.sql` | Private `credentials` bucket: applicants write but never read back, two-minute signed URLs, every open written to the audit log |
| `0008_account_erasure.sql` | `erase_my_account()`, which works at AAL1 and cascades through MFA factors - unenrolling a verified factor needs AAL2, which a restored session never has |
| `0009_queue_stats_alignment.sql` | Fixed a desk that counted one pending application and listed none: the queue view and the statistics used different predicates, and three tables created after 0001 never received their grants |
| `0010_leaderboards.sql` | Chosen handles constrained in the database, session submission with range, duration and rate limits, and the two ranked boards |
| `0011_id_verification.sql` | SA ID binding for every account: hash + last-four, Luhn + DOB check, unique hash, lab linkage to chosen lab, verified by review desk |
| `0012_triage_duplicates.sql` | Triage now spots a document uploaded identically to another account (SHA-256 fingerprint) and an account with no SA ID, and the queue shows the duplicate signal without opening the file |
| `0013_onboarding_gate.sql` | An account that has not finished signing up can do nothing: `onboarding_completed` on the profile, and health and training reads refused until it is true |
| `0014_pending_signups.sql` | A signup only counts once onboarding finishes: `identity.signup_state()`, `identity.reclaim_signup()` which removes a provisional row left by an abandoned attempt, and `identity.purge_abandoned_signups()` |
| `0015_supervisor_view.sql` | A verified doctor's supervisor view: the cohort's recent runs by pseudonymous handle, a short coaching note against one run, and `my_coach_notes()` so the trainee reads it. No health data on the path, and `training.is_supervisor()` re-checks the role in the database |
| `0016_stopped_runs.sql` | A stopped run is recorded instead of thrown away: `submit_training_session` holds a declared stopped run to a 3 second floor while a completed one still needs 20, and `my_training_runs()` lets a trainee read their own history through the public schema rather than needing `training` exposed in the API settings |
| `0017_health_vault.sql` | The patient's vault is read from the database: `my_health_vault()` returns the caller's own panels, breathing recordings and check-ins through the public schema. Until this existed the client never fetched `health.lab_panels`, so a result stored in Postgres appeared nowhere on the phone |

**Self-asserted vs system-concluded** is the organising principle.
`identity.profiles` is the user's to edit. `identity.assurance` carries role and
verification status, so the client has a SELECT policy and **no write policy at
all** - its only writers are the signup trigger, the verification service, and
one narrow capped RPC. A self-selected medical role can reach `PENDING` and
nothing further; promotion is the exclusive preserve of the verification
service, with `identity.reject_self_promotion()` as the backstop.

---

## What is actually implemented

Not mocked. Real state machines, real persistence, real enforcement.

| Area | Implementation |
| --- | --- |
| Persona bifurcation | Tab bar, theme tokens, density and copy all re-bind off `identity.experience`. Route guards prevent cross-persona access. |
| Password storage | Server-side in Supabase (bcrypt). The prototype's client-side PBKDF2-SHA256 path remains in `lib/crypto.ts` for demo mode only - production must never hash client-side. |
| OTP | Real email OTP issued and verified by Supabase GoTrue, delivered via Resend SMTP. The prototype's local OTP engine (hashed at rest, 5-min TTL, single-use, attempt and resend limits) still backs demo mode. |
| MFA | **Authenticator app is real** - Supabase TOTP factors, enrolled by QR, verified before activation, unenrolled server-side on removal. Passkey / SMS rows remain prototype state pending Capacitor 8 and a registered domain. |
| Verification lifecycle | `PENDING -> UNDER_REVIEW -> VERIFIED / INFO_REQUIRED / REJECTED / EXPIRED`, with a review-note history. Every state reachable from Profile -> Professional Verification. |
| RBAC | Policy matrix in `lib/rbac.ts` for the UI, and Row Level Security in PostgreSQL as the real boundary. Admins explicitly hold **no** health-data permission. |
| Step-up auth | 10 sensitive operations gated behind re-authentication with a 5-minute validity window. |
| Safety gate | Runs **before** the reassurance engine. When triggered, the reassurance path is unreachable - not hidden, unreachable. |
| Reassurance cooldown | Overlapping symptom within 6 hours diverts to a "what changed / what didn't" screen instead of re-analysing. |
| Sensor pipeline | DeviceMotion + DeviceOrientation with a pointer fallback; real baseline calibration with a quality threshold and a failure path that does not blame the user. |
| Scoring | Stability, accuracy, control, consistency and precision derived from actual captured samples. Tremor frequency via zero-crossing estimate. Edge delta is fully attributable. |
| Data domains | Health vault and training identity are separate structures with no join path. Leaderboards carry a pseudonymous handle and a score - nothing else. |
| Audit trail | Append-only, 40+ event types, no delete path in the UI. `audit.events` exists server-side with RLS. |

### Flows you can walk end to end

- **Onboarding** - three intents (Personal health / Medical training / Healthcare professional), each with its own step sequence. Patient: 7 steps. Student: 11. Professional: 14, including identity verification and registry submission.
- **Hypochondria Neutralizer** - entry -> structured input -> red-flag questions -> safety gate -> cooldown check -> calm processing -> reassurance -> bands -> close-the-loop. Trigger the emergency branch by ticking any red-flag qualifier.
- **Surgeon's Edge** - landing -> exercise select -> sensor prep -> calibration -> tissue brief -> live training with layered haptics and POP feedback -> personal result -> Edge Score breakdown -> leaderboard, in that order.

### Deliberate UX decisions carried over from the blueprint

- Patient Home leads with an interpretive card, never three percentage dashboards.
- Lab numbers live one level deeper behind "Show the numbers".
- The Neutralizer is never labelled with alarm language; the home entry point reads "Feeling worried about a symptom?".
- No fake precision. Bands are broad, and the language-first framing ("most consistent with / what would change this") is the primary presentation.
- The Neutralizer's final screen tells the user to stop checking.
- Medical Home leads with Edge Score and Resume Session; health modules are demoted to "Other tools".
- The leaderboard is withheld until after the personal result.

---

## Information still needed from you

Every one of these appears **in the app itself** as an amber note on the exact screen it
affects, so nothing gets lost between this document and the build.

### Clinical governance - blocking
1. Authorship and sign-off of the red-flag rule set (`lib/safety.ts`). Current rules are illustrative scaffolding.
2. Sign-off on the "when to seek help" reference list and the interpretive lab wording.
3. Whether any probability band is clinically validated for this population. If not, ship language-only and delete the bars.
4. Regulatory classification of the breathing analysis feature, and of the Neutralizer itself.
5. Review dates on every educational article.

### Identity and verification
6. Identity-verification vendor and the biometric-data processing agreement under POPIA.
7. Whether a lawful, contracted verification route into the HPCSA / SANC registers exists - or whether a human review desk staffs this at launch. **Legal sign-off required before any registry integration.**
8. The confirmed professional-category list and the board each maps to.
9. Authoritative institution list, and which universities will confirm enrolment directly.
10. OCR/extraction vendor for comparing document fields against submitted details. The reviewer reads the uploaded documents by eye; an on-device reader was built and then removed, because a reviewer deciding a real application should be looking at the document.
11. Verification SLA to display, who staffs the queue, and the appeal path for rejections.

### Security and platform
12. ~~Managed identity platform.~~ **Resolved - Supabase (GoTrue).** `lib/crypto.ts` and `lib/app.ts` are now adapters, with demo mode retained behind `VITE_AUTH_MODE`.
13. ~~Server-side Argon2id parameters.~~ **Resolved** - hashing is Supabase's, server-side.
14. Transactional email - **Resend** over SMTP, currently on the shared `onboarding@resend.dev` sender, which only delivers to the account owner and is spam-filed. A verified domain is still needed. SMS provider still open.
15. WebAuthn relying-party ID and origin; TOTP issuer name.
16. Credential storage bucket, KMS key, and the retention period agreed with legal.
17. Audit-log shipping target (WORM store or SIEM), retention period, and which events page on-call.
18. Recovery SLA, manual-review staffing, and the fraud thresholds that force review.

### Legal and compliance
19. **POPIA vs HIPAA applicability analysis.** HIPAA is a US framework whose application depends on the entities involved; a South African deployment needs its own analysis covering consent, cross-border transfer basis, retention, and breach handling.
20. Legal entity operating Synaptix, and the Information Officer's details.
21. Versioned Terms, Privacy Notice and health-information consent wording, with version recorded against each acceptance.
22. Data-subject request workflow, statutory response deadline, and what "delete" means under a legal hold.

### Product and content
23. Real lab ingestion - HL7/FHIR feed or lab partner API - plus reference ranges by assay, age band and sex.
24. The exercise catalogue, difficulty curves, and curriculum mapping.
25. The final Edge Score formula, its normalisation across device classes, and validation that it correlates with anything meaningful.
26. Whether Edge Score is ever shared with an institution, and whether instructors see individual trainee scores.
27. Cohort definitions, ranking reset cadence, display-name moderation rules.
28. Who authors monitoring recommendations - the app, the user, or their clinician.
29. Native sensor sampling rates and a calibration profile per supported device class.
30. Emergency numbers and care pathways per launch market; nearest-facility data source; whether Synaptix stores an emergency contact.
31. Logo asset and product name lock-up.

---

## Source map

```
src/
  lib/
    types.ts       Domain model - auth, identity, health vault, training, audit
    crypto.ts      Password hashing, OTP lifecycle, credential masking
    rbac.ts        Permission matrix, step-up policy, session policy
    safety.ts      Red-flag gate, cooldown evaluation, reassurance engine
    training.ts    Sensor source, calibration, layers, haptics, scoring, leaderboard
    store.ts       Persisted state, audit writer, seed data
    app.ts         Registration, login, verification lifecycle, session actions
  components/      Phone shell, tab bar, design-system primitives, inspector
  screens/         Onboarding · Login · PatientHome · Health · Calm ·
                   MedicalHome · Train · Scores · Profile · SecurityScreens
```

Auth and identity persist in Supabase. The health vault and training content are
still seeded illustrative data held in `localStorage` - the schema and RLS for
them exist in `0001`, but nothing writes to those tables yet. Reset from the
inspector or Profile -> Reset prototype data, which also signs out of Supabase.

---

## Two notes on the blueprint itself

**The Neutralizer's hardest problem is not the gate, it's the exit.** The gate is a rule
engine and it either fires or it doesn't. Getting a health-anxious user to *stop* is a
behavioural problem, and it is the thing most likely to be quietly dropped under delivery
pressure because it makes the engagement metrics worse. The cooldown and the
close-the-loop screen are built here; protect them.

**"Medical student" and "verified doctor" diverge more than the four-tab structure
suggests.** Both currently land on Train / Scores. A verified doctor with
`health:read:authorised_patients` eventually needs a patient-facing surface that has no
home in the current IA. Worth deciding now whether that is a third experience profile or
a section inside the medical one - retrofitting it later is where the "two disconnected
products" risk actually returns.
