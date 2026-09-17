# 06 - Open items

Everything v1 cannot decide on its own. Each item also appears **in the app**, as an amber `FillIn` note on the screen it affects.

Before any real user sees Synaptix, `grep -r "FillIn" src/screens` should return nothing.

---

## Blocking - clinical governance

Nothing ships to a real patient until these are resolved.

| # | Item | Where |
| --- | --- | --- |
| 1 | **Authorship and sign-off of the red-flag rule set.** `lib/safety.ts` is illustrative scaffolding. Must be clinically authored, versioned and regression tested. A false negative here is the highest-severity failure in the product. | Neutralizer safety gate |
| 2 | Sign-off on the "when to seek help" reference list | Calm -> Warning signs |
| 3 | Sign-off on interpretive lab wording - every band and phrase | Health -> Labs |
| 4 | Whether any probability band is clinically validated for this population. **If not, ship the language-only version and delete the bars.** | Neutralizer screen 6 |
| 5 | Regulatory classification of the breathing analysis, and of the Neutralizer itself | Health -> Breathing |
| 6 | Review dates on every educational article | Health -> Learn |
| 7 | Who authors monitoring recommendations - app, user, or clinician - and the governance around it | Health -> Monitoring |

---

## Identity and verification

| # | Item | Where |
| --- | --- | --- |
| 8 | Identity-verification vendor, and the biometric-data processing agreement under POPIA | Onboarding -> Identity verify |
| 9 | **Whether a lawful, contracted verification route into the HPCSA / SANC registers exists** - or whether a human review desk staffs launch. Legal sign-off required before any registry integration. | Onboarding -> Registration |
| 10 | Confirmed professional-category list and the board each maps to | Onboarding -> Role detail |
| 11 | Authoritative institution list; which universities will confirm enrolment directly | Onboarding -> Institution |
| 12 | OCR / extraction vendor for comparing document fields against submitted details | Onboarding -> Documents |
| 13 | Verification SLA to display, queue staffing, and the appeal path for rejections | Onboarding -> Review |

---

## Security and platform

| # | Item | Where |
| --- | --- | --- |
| 14 | **Managed identity platform** - Auth0 / Entra External ID / Cognito / Keycloak. Building auth, recovery, MFA and session management in-house is not recommended. Once chosen, `lib/crypto.ts` and `lib/app.ts` become adapters. | Profile -> Sign-in and MFA |
| 15 | Server-side Argon2id parameters. Production must not hash client-side. | `lib/crypto.ts` header |
| 16 | Transactional email / SMS provider, sender identity, message templates | Onboarding -> OTP |
| 17 | WebAuthn relying-party ID and origin; TOTP issuer name | Login -> MFA |
| 18 | Credential storage bucket, KMS key, retention period agreed with legal | Onboarding -> Documents |
| 19 | Audit-log shipping target (WORM store or SIEM), retention, which events page on-call | Profile -> Activity log |
| 20 | Recovery SLA, manual-review staffing, fraud thresholds forcing review | Recovery flow |
| 21 | Move persistence off `localStorage` -> encrypted native storage -> server-side | `lib/store.ts` |
| 22 | Certificate pinning, jailbreak / root detection | Native builds |
| 23 | iOS screenshot protection - no `FLAG_SECURE` equivalent exists | `AppDelegate.swift` |
| 24 | Biometric step-up wired to Face ID / fingerprint | `useStepUp()` |

---

## Legal and compliance

| # | Item |
| --- | --- |
| 25 | **POPIA vs HIPAA applicability analysis.** HIPAA is a US framework whose application depends on the entities involved. A South African deployment needs its own analysis covering consent, cross-border transfer basis, retention and breach handling. |
| 26 | Legal entity operating Synaptix, and the Information Officer's details |
| 27 | Versioned Terms, Privacy Notice and health-information consent wording, with the version recorded against each acceptance |
| 28 | Data-subject request workflow, statutory response deadline, and what "delete" means under a legal hold |
| 29 | App Store / Play health-data declarations and privacy manifests |

---

## Product and content

| # | Item | Where |
| --- | --- | --- |
| 30 | Real lab ingestion - HL7 / FHIR feed or lab partner API - plus reference ranges by assay, age band and sex | Patient Home, Labs |
| 31 | Exercise catalogue, difficulty curves, curriculum mapping | Train |
| 32 | Final Edge Score formula, normalisation across device classes, and validation that it correlates with anything meaningful | Train -> Edge Score |
| 33 | Whether Edge Score is shared with an institution; whether instructors see individual scores | Scores |
| 34 | Cohort definitions, ranking reset cadence, display-name moderation | Scores -> Leaderboard |
| 35 | Native sensor sampling rates and a calibration profile per device class | Train -> Sensor prep |
| 36 | Emergency numbers and care pathways per market; nearest-facility data source; whether Synaptix stores an emergency contact | Neutralizer -> Safety gate |
| 37 | Minimum entries before worry-pattern insights are shown, and how to stop that becoming another thing to monitor | Calm -> Patterns |
| 38 | Logo asset and product name lock-up | Onboarding -> Welcome |
| 39 | **A maintained moderation service with isiZulu, isiXhosa, Afrikaans and Sesotho coverage.** `lib/moderation.ts` is an English wordlist - a floor, not a solution. Also needs impersonation review and a human appeal path. | Display name, Onboarding identity |

---

## Accessibility - deferred to v2

Not `FillIn` notes, but genuine gaps worth folding into the revamp.

| Item | Status |
| --- | --- |
| Semantic elements, `aria-pressed`, `role="switch"`, `aria-label` | Done |
| Visually-hidden `.sr` class, focus-visible states, 44 px targets | Done |
| Focus trap in `Sheet` | **Missing** |
| `prefers-reduced-motion` | **Missing** - matters for the breathing orb and POP animation |
| Screen-reader pass | **Not done** |
| Contrast audit | **Not done** - `--text-faint` on `--card` is likely below AA |
| Dynamic type / user font scaling | **Not tested** |

---

## Two architectural observations

Recorded during the build, still unresolved.

**1. The Neutralizer's hardest problem is the exit, not the gate.**

The gate is a rule engine - it fires or it does not. Getting a health-anxious user to *stop* is a behavioural problem, and it is the thing most likely to be quietly dropped under delivery pressure, because it makes engagement metrics worse. The cooldown and the close-the-loop screen are built. Protect them.

**2. "Medical student" and "verified doctor" diverge more than four tabs can hold.**

Both currently land on Train / Scores. A verified doctor holding `health:read:authorised_patients` eventually needs a patient-facing surface that has no home in the current IA. Decide now whether that is a third experience profile or a section within the medical one - retrofitting it later is exactly where the "two disconnected products" risk returns.
