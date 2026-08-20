# Synaptix

**Version 2.0.0-dev** — light-first medical palette, Surgical Tray navigation, accessibility layer.
v1.0.0 is tagged and archived at `synaptix-v1.0.0.zip`.

A working mobile app built to the blueprint: **one platform, two experiences.**

Shared authentication, data infrastructure and compliance controls — with navigation,
terminology, visual hierarchy and default actions that adapt to the user's declared
persona.

```bash
npm install
npm run dev          # http://localhost:5173
npm run doctor       # check native build prerequisites
npm run apk          # build an installable Android APK
```

## Documentation

| Document | Covers |
| --- | --- |
| [docs/00-OVERVIEW](docs/00-OVERVIEW.md) | What v1 is, how it was built, file map |
| [docs/01-ARCHITECTURE](docs/01-ARCHITECTURE.md) | Stack, data model, state, routing, persona switch |
| [docs/02-FEATURES](docs/02-FEATURES.md) | Every feature and how it was implemented |
| [docs/03-SECURITY](docs/03-SECURITY.md) | Auth, crypto, RBAC, verification, audit, step-up |
| [docs/04-DESIGN-SYSTEM](docs/04-DESIGN-SYSTEM.md) | Tokens, persona theming, components, navigation |
| [docs/05-NATIVE-BUILD](docs/05-NATIVE-BUILD.md) | Capacitor, Android, iOS, platform abstraction |
| [docs/06-OPEN-ITEMS](docs/06-OPEN-ITEMS.md) | 38 items awaiting a decision or content |
| [docs/07-CHANGELOG](docs/07-CHANGELOG.md) | Build history |
| **[docs/08-MODIFICATION-GUIDE](docs/08-MODIFICATION-GUIDE.md)** | **Start here for the v2 nav swap and UI revamp** |
| [docs/09-SURGICAL-TRAY](docs/09-SURGICAL-TRAY.md) | The Surgical Tray navigation — what was ported, how to edit tabs |
| [docs/10-V2-THEME](docs/10-V2-THEME.md) | v2 palette, day/night, accessibility settings, splash |
| [BUILD.md](BUILD.md) | Compiling and installing, with troubleshooting |

---

## What is actually implemented

Not mocked. Real state machines, real persistence, real enforcement.

| Area | Implementation |
| --- | --- |
| Persona bifurcation | Tab bar, theme tokens, density and copy all re-bind off `identity.experience`. Route guards prevent cross-persona access. |
| Password storage | PBKDF2-SHA256, 210k iterations, unique 16-byte salt, via WebCrypto. No plaintext exists anywhere. |
| OTP | Cryptographically generated, hashed at rest, 5-min TTL, single-use, 5-attempt limit, 3-resend limit, 30s resend cooldown, invalidated on success. |
| MFA | Passkey / authenticator / email / SMS with the preferred–secondary–fallback hierarchy enforced when picking the primary factor. |
| Verification lifecycle | `PENDING → UNDER_REVIEW → VERIFIED / INFO_REQUIRED / REJECTED / EXPIRED`, with a review-note history. Every state reachable from Profile → Professional Verification. |
| RBAC | Policy matrix in `lib/rbac.ts`, evaluated per permission. Admins explicitly hold **no** health-data permission. |
| Step-up auth | 10 sensitive operations gated behind re-authentication with a 5-minute validity window. |
| Safety gate | Runs **before** the reassurance engine. When triggered, the reassurance path is unreachable — not hidden, unreachable. |
| Reassurance cooldown | Overlapping symptom within 6 hours diverts to a "what changed / what didn't" screen instead of re-analysing. |
| Sensor pipeline | DeviceMotion + DeviceOrientation with a pointer fallback; real baseline calibration with a quality threshold and a failure path that does not blame the user. |
| Scoring | Stability, accuracy, control, consistency and precision derived from actual captured samples. Tremor frequency via zero-crossing estimate. Edge delta is fully attributable. |
| Data domains | Health vault and training identity are separate structures with no join path. Leaderboards carry a pseudonymous handle and a score — nothing else. |
| Audit trail | Append-only, 40+ event types, no delete path in the UI. |

### Flows you can walk end to end

- **Onboarding** — three intents (Personal health / Medical training / Healthcare professional), each with its own step sequence. Patient: 7 steps. Student: 11. Professional: 14, including identity verification and registry submission.
- **Hypochondria Neutralizer** — entry → structured input → red-flag questions → safety gate → cooldown check → calm processing → reassurance → bands → close-the-loop. Trigger the emergency branch by ticking any red-flag qualifier.
- **Surgeon's Edge** — landing → exercise select → sensor prep → calibration → tissue brief → live training with layered haptics and POP feedback → personal result → Edge Score breakdown → leaderboard, in that order.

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

### Clinical governance — blocking
1. Authorship and sign-off of the red-flag rule set (`lib/safety.ts`). Current rules are illustrative scaffolding.
2. Sign-off on the "when to seek help" reference list and the interpretive lab wording.
3. Whether any probability band is clinically validated for this population. If not, ship language-only and delete the bars.
4. Regulatory classification of the breathing analysis feature, and of the Neutralizer itself.
5. Review dates on every educational article.

### Identity and verification
6. Identity-verification vendor and the biometric-data processing agreement under POPIA.
7. Whether a lawful, contracted verification route into the HPCSA / SANC registers exists — or whether a human review desk staffs this at launch. **Legal sign-off required before any registry integration.**
8. The confirmed professional-category list and the board each maps to.
9. Authoritative institution list, and which universities will confirm enrolment directly.
10. OCR/extraction vendor for comparing document fields against submitted details.
11. Verification SLA to display, who staffs the queue, and the appeal path for rejections.

### Security and platform
12. **Managed identity platform** (Auth0 / Entra External ID / Cognito / Keycloak). Building auth, recovery, MFA and session management in-house is not recommended. Once chosen, `lib/crypto.ts` and `lib/app.ts` become adapters.
13. Server-side Argon2id parameters (the browser can only offer PBKDF2 — production must not hash client-side).
14. Transactional email/SMS provider, sender identity, message templates.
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
23. Real lab ingestion — HL7/FHIR feed or lab partner API — plus reference ranges by assay, age band and sex.
24. The exercise catalogue, difficulty curves, and curriculum mapping.
25. The final Edge Score formula, its normalisation across device classes, and validation that it correlates with anything meaningful.
26. Whether Edge Score is ever shared with an institution, and whether instructors see individual trainee scores.
27. Cohort definitions, ranking reset cadence, display-name moderation rules.
28. Who authors monitoring recommendations — the app, the user, or their clinician.
29. Native sensor sampling rates and a calibration profile per supported device class.
30. Emergency numbers and care pathways per launch market; nearest-facility data source; whether Synaptix stores an emergency contact.
31. Logo asset and product name lock-up.

---

## Source map

```
src/
  lib/
    types.ts       Domain model — auth, identity, health vault, training, audit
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

State persists to `localStorage`. Reset from the inspector or Profile → Reset prototype data.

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
a section inside the medical one — retrofitting it later is where the "two disconnected
products" risk actually returns.
