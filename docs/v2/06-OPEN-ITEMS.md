# 06 - Open items

Everything v2 cannot decide on its own. Most also appear **in the app** as amber
`FillIn` notes on the screen they affect.

Before any real user sees Synaptix, `grep -r "FillIn" src/screens` should return
nothing.

---

## Blocking - clinical governance

Nothing ships to a real patient until these are resolved.

| # | Item | Where |
| --- | --- | --- |
| 1 | **Authorship and sign-off of the red-flag rule set.** `lib/safety.ts` is illustrative scaffolding. Must be clinically authored, versioned and regression tested. A false negative is the highest-severity failure in the product. | Neutralizer safety gate |
| 2 | Sign-off on the "when to seek help" reference list | Calm -> Warning signs |
| 3 | Sign-off on interpretive lab wording - every band and phrase | Tests -> Labs |
| 4 | Whether any probability band is clinically validated for this population. **If not, ship the language-only version and delete the bars.** | Neutralizer screen 6 |
| 5 | Regulatory classification of the breathing analysis, and of the Neutralizer itself | Tests -> Breathing |
| 6 | Review dates on every educational article | Tests -> Learn |
| 7 | Who authors monitoring recommendations - app, user, or clinician | Tests -> Monitoring |

---

## Identity and verification

| # | Item | Where |
| --- | --- | --- |
| 8 | Identity-verification vendor, and the biometric-data processing agreement under POPIA | Onboarding -> Identity verify |
| 9 | **Whether a lawful, contracted route into the HPCSA / SANC registers exists** - or whether a human review desk staffs launch. Legal sign-off required before any registry integration. | Onboarding -> Registration |
| 10 | Confirmed professional-category list and the board each maps to | Onboarding -> Role detail |
| 11 | Authoritative institution list; which universities confirm enrolment directly | Onboarding -> Institution |
| 12 | OCR / extraction vendor for comparing document fields to submitted details | Onboarding -> Documents |
| 13 | Verification SLA, queue staffing, and the appeal path for rejections | Onboarding -> Review |
| 14 | Under-18 policy. Synaptix is 18+; supporting minors needs guardian consent, a clinical review of the Neutralizer, and age-appropriate reference ranges - not a lower number. | Onboarding -> Identity |

---

## Security and platform

| # | Item | Where |
| --- | --- | --- |
| 15 | **Managed identity platform** - Auth0 / Entra External ID / Cognito / Keycloak. Once chosen, `lib/crypto.ts` and `lib/app.ts` become adapters. | Profile -> Sign-in and MFA |
| 16 | Server-side Argon2id. Production must not hash client-side. | `lib/crypto.ts` |
| 17 | Transactional email / SMS provider, sender identity, templates | Onboarding -> OTP |
| 18 | WebAuthn relying-party ID and origin; TOTP issuer name | Login -> MFA |
| 19 | Credential storage bucket, KMS key, retention agreed with legal | Onboarding -> Documents |
| 20 | Audit-log shipping target (WORM store or SIEM), retention, paging rules | Profile -> Activity log |
| 21 | Recovery SLA, manual-review staffing, fraud thresholds | Recovery flow |
| 22 | `localStorage` -> encrypted native storage -> server-side | `lib/store.ts` |
| 23 | Certificate pinning, jailbreak / root detection | Native builds |
| 24 | iOS screenshot protection - no `FLAG_SECURE` equivalent | `AppDelegate.swift` |
| 25 | Biometric step-up wired to Face ID / fingerprint | `useStepUp()` |
| 26 | **Remove the `#/reset` route** before any build reaching a real user | `screens/Reset.tsx` |
| 27 | Profile photos belong in private object storage with credential-document controls, not the identity record | Account |
| 28 | A maintained moderation service with isiZulu, isiXhosa, Afrikaans and Sesotho coverage, plus a human appeal path | `lib/moderation.ts` |

---

## Legal and compliance

| # | Item |
| --- | --- |
| 29 | **POPIA vs HIPAA applicability analysis.** HIPAA is a US framework whose application depends on the entities involved. A South African deployment needs its own analysis covering consent, cross-border transfer basis, retention and breach handling. |
| 30 | Legal entity operating Synaptix, and the Information Officer's details |
| 31 | Versioned Terms, Privacy Notice and health-information consent wording, with the version recorded against each acceptance |
| 32 | Data-subject request workflow, statutory deadline, and what "delete" means under a legal hold |
| 33 | App Store / Play health-data declarations and privacy manifests |
| 34 | **Licensing for the instrument photographs.** They are product-listing images used for prototyping. Confirm commercial rights or reshoot; sources are in `assets-source/`. |

---

## Product and content

| # | Item | Where |
| --- | --- | --- |
| 35 | Real lab ingestion - HL7 / FHIR or a lab partner API - plus reference ranges by assay, age band and sex | Tests |
| 36 | Exercise catalogue, difficulty curves, curriculum mapping | Train |
| 37 | Final Edge Score formula, normalisation across device classes, and validation that it correlates with anything meaningful | Train -> Edge Score |
| 38 | Whether Edge Score is shared with an institution; whether instructors see individual scores | Scores |
| 39 | Cohort definitions, ranking reset cadence, display-name moderation rules | Scores -> Leaderboard |
| 40 | Native sensor sampling rates and a calibration profile per device class | Train -> Sensor prep |
| 41 | Emergency numbers and care pathways per market; nearest-facility data source; whether an emergency contact is stored | Neutralizer -> Safety gate |
| 42 | Minimum entries before worry-pattern insights appear | Calm -> Patterns |
| 43 | Logo asset and product name lock-up | Splash |

---

## Accessibility - partially closed in v2

| Item | Status |
| --- | --- |
| Semantic elements, `aria-pressed`, `role="switch"`, `aria-label` | Done in v1 |
| Day / night / automatic themes | **Done in v2** |
| High contrast mode | **Done in v2** |
| Text and layout scaling to 150% | **Done in v2** |
| Alternative typefaces including a wide low-vision face | **Done in v2** |
| `prefers-reduced-motion` honoured app-wide | **Done in v2** |
| Tray label contrast raised past AA | **Done in v2** |
| Focus trap in `Sheet` | Missing |
| Screen-reader pass | Not done |
| Formal WCAG audit across all four theme/contrast combinations | Not done |
| OS dynamic-type support | Not tested |

---

## Two architectural observations

Recorded in v1, still unresolved.

**1. The Neutralizer's hardest problem is the exit, not the gate.** The gate is a
rule engine; it fires or it does not. Getting a health-anxious user to *stop* is
behavioural, and it is the thing most likely to be quietly dropped under delivery
pressure because it makes engagement metrics worse. The cooldown and the
close-the-loop screen are built. Protect them.

**2. "Medical student" and "verified doctor" diverge more than four tabs can
hold.** Both land on Train. A verified doctor holding
`health:read:authorised_patients` eventually needs a patient-facing surface with
no home in the current IA. Decide now whether that is a third experience profile
or a section within the medical one - retrofitting is where the "two disconnected
products" risk returns.
