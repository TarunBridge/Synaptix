# 02 - Features

Every feature in v1, what it does, and how it was implemented.

---

## 1. Onboarding

`src/screens/Onboarding.tsx` · 787 lines

A step machine whose step *list* is computed from the user's declared intent, rather than a fixed wizard with skipped pages.

```ts
function stepsFor(d: DraftAccount): StepId[] {
  if (d.intent === 'PERSONAL_HEALTH')
    return ['welcome','intent','identity','contact','password','emailOtp','mfa','consent']
  if (d.intent === 'MEDICAL_TRAINING')
    return [...,'institution','studentMethod','documents','consent','review']
  return [...,'phoneOtp','mfa','identityVerify','registration','documents','consent','review']
}
```

Patient: 7 steps. Medical student: 11. Healthcare professional: 14. The progress indicator is always honest because it counts the real list.

### The intent selector

Per blueprint §25, the role question is framed by **use**, not job title:

- *Personal health* - "I'm using Synaptix to understand and monitor my health."
- *Medical training* - "I'm a medical student or trainee."
- *Healthcare professional* - "I'm a qualified healthcare professional."

This avoids the dangerous shorthand that medical user = doctor, and it reads as a question about the user rather than a form field.

### Steps implemented

| Step | Notes |
| --- | --- |
| Welcome | Product intro |
| Intent | Three-way, with the "selecting this grants nothing" disclaimer |
| Role detail | Professionals only - Doctor / Nurse / Allied health |
| Identity | Legal name required to match registration; DOB for professionals |
| Contact | Email always; phone mandatory for professionals |
| Password | Live strength meter, passkey offer, "never stored" explanation |
| Email OTP | Full challenge lifecycle - see [03-SECURITY](03-SECURITY.md) |
| Phone OTP | Professionals only |
| MFA | Four methods with a preferred/secondary/fallback hierarchy |
| Identity verify | Document + liveness simulation, professionals only |
| Institution | University picker + student number |
| Student method | University email / student card / enrolment letter / institution confirmation |
| Registration | Regulatory body + registration number |
| Documents | Upload with a full "what happens to this document" disclosure |
| Consent | Five items, three required, separably granted |
| Review | Pending state, what is and isn't unlocked |

### Password strength

`scorePassword()` in `crypto.ts` returns a 0-4 score plus the specific unmet requirements, rendered as a checklist rather than a bare meter. Continue is blocked below 3.

### Document upload

Files never leave the device in v1. The record captures filename, MIME, size and a synthetic private storage reference:

```ts
storageRef: `private://credentials/${userId}/${crypto.randomUUID()}`
retentionPolicy: 'DELETE_AFTER_VERIFICATION'
```

The UI states the five handling guarantees - TLS upload, private storage, encryption at rest, short-lived signed access, audit trail, deletion after verification.

---

## 2. Login and recovery

`src/screens/Login.tsx` · 174 lines

Credentials -> MFA method selection -> OTP if required. Passkey offered first when registered, with a divider before the password path.

Password verification is genuine: `verifyPassword()` re-derives PBKDF2 with the stored salt and compares in near-constant time. A wrong password writes `LOGIN_FAILURE` to the audit log.

**Recovery** (§21) is presented as an irreducible sequence, visualised as a timeline: verify identity -> recovery factor -> *additional verification for verified professionals* -> security review -> reset authentication -> revoke all sessions. The point being made is that losing a phone must not become a way around MFA.

---

## 3. Patient Home

`src/screens/PatientHome.tsx` · 126 lines

Four levels of information priority, in order.

**Level 1 - Reassurance.** A hero card: "Looking steady / Nothing needs your attention right now." Interpretive, single-glance, no number.

**Level 2 - What changed.** Interpretive result cards:

> **Blood Work** - Reviewed · 2 days ago
> Looking steady
> 8 results reviewed · 6 within expected range · 2 worth discussing with your healthcare professional

**Level 3 - Contextual entry to Calm.** Never alarm-styled:

> Feeling worried about a symptom?
> Let's look at what your recent patterns suggest. -> *Check it calmly*

**Level 4 - Recent activity.** A merged, time-sorted feed.

### What was deliberately not built

No percentage dashboards. The blueprint warned that `Blood 82% / Breathing 74% / Risk 81%` turns the home screen into a health-performance scoreboard, and for an anxious user every number becomes something to re-check. Numbers exist, one level deeper, behind an explicit **Show the numbers** toggle in the lab detail screen.

---

## 4. Health tab

`src/screens/Health.tsx` · 381 lines · 8 routes

Informational, not diagnostic - the framing is enforced in copy throughout.

| Route | Content |
| --- | --- |
| `/app/health` | Overview + six section links |
| `.../labs` | Panel list with interpretive summaries |
| `.../labs/:panelId` | Detail - flagged first, in-range collapsed, numbers hidden |
| `.../breathing` | Latest reading, pattern label, history |
| `.../trends` | Bar chart with a plain-language interpretation |
| `.../analyses` | Previous symptom check-ins |
| `.../monitoring` | Recommended monitoring, each with an end point |
| `.../learn` | Four educational articles |

### Lab detail

Analytes are classified by `outOfRange()` against per-analyte reference ranges. Out-of-range items surface under **Worth discussing** with an explanatory note; in-range items collapse to a list of `In range` badges.

`AnalyteBar` renders the value as a dot positioned within the reference band - only when the user opts in.

### The educational content

Written to reduce reassurance-seeking rather than feed it. "What a reference range actually is" explains that by definition about 1 in 20 healthy people fall outside one - pre-empting the anxiety a flagged result creates.

---

## 5. Calm tab and the Hypochondria Neutralizer

`src/screens/Calm.tsx` · 750 lines

The largest and most safety-critical part of v1.

### Tab landing

Named to answer *"this is where I go when I'm worried"* - never "Symptoms" or "Diagnosis". Primary action: **I'm feeling worried**. Beneath it: breathing, grounding, previous sessions, worry patterns.

### The flow

A nine-state machine in one component:

```
entry -> input -> flags -> ┬-> gate       (red flag -> hard stop)
                        ├-> cooldown   (recent overlapping check)
                        └-> processing -> result -> bands -> close
```

**Screen 1 - Entry.** Animated breathing orb. "Let's slow this down." The screen exists to reduce urgency before any data is collected.

**Screen 2 - Symptom input.** Structured, not a free-text box: seven symptom chips, four onset options, a 1-10 intensity slider, optional free text last. Lower cognitive load while worried.

**Screen 3 - Safety gate.** Red-flag qualifiers surface conditionally per selected symptom, from `RED_FLAG_QUESTIONS`. Chest sensation asks about crushing pressure, radiation to arm/jaw, cold sweat. Headache asks about thunderclap onset, neurological deficit, stiff neck with fever.

If any fires:

```ts
if (g.triggered) {
  audit('SAFETY_GATE_TRIGGERED', 'SUCCESS', g.reasons.join('; '))
  persist(g, 'ESCALATED')
  setStage('gate')
  return          // the reassurance path is unreachable, not hidden
}
```

The emergency screen offers call emergency services, find nearest ED, call emergency contact, plus interim guidance. It states plainly: *"Synaptix will not offer reassurance while this state is active. This is deliberate."*

**Cooldown** (§4.2). `evaluateCooldown()` looks for an overlapping symptom within 6 hours. If found, the flow diverts to a **what changed / what hasn't** comparison instead of re-analysing. After three checks in seven days it adds a gentle observation that frequent checking tends to amplify worry, and offers breathing instead. An escape hatch exists - *"Something feels genuinely different"* - because a hard block would be unsafe.

**Screen 4 - Processing.** Three sequential, calm, deterministic lines: *Looking at your recent patterns... / Comparing today's information with your previous observations... / Looking for common patterns...* Never "Analyzing your medical condition", which is itself anxiogenic.

**Screen 5 - Result.** Pattern language, never diagnosis:

> Your recent entries show a pattern that is more consistent with common, non-specific causes than with a clear medical emergency.

Followed by **Why we're saying that** - prior occurrences, resolution without escalation, no new high-risk pattern, stability - and the non-diagnostic disclaimer.

**Screen 6 - Probability without panic.** Three broad bands, never a precise percentage. The bars are secondary; the primary presentation is language:

- Most consistent with: common / benign patterns
- Less consistent with: high-risk patterns
- **What would change this:** the specific warning signs that matter

That last section teaches the user what evidence is relevant, which is the opposite of encouraging repeat checking.

**Screen 7 - Close the loop.** *"You've done enough checking for now."* Take a breath / Return home / Review what would warrant medical attention. Plus: *"We won't prompt you to re-check this."*

### Exercises

- **Breathing** - 4-7-8 cycle, orb scaling with CSS transitions matched to each phase duration, cycle counter.
- **Grounding** - 5-4-3-2-1 sensory sequence.
- **Worry patterns** - check-ins bucketed into six four-hour bands, with observations.
- **Warning signs** - a reference list split into emergency vs appointment, so the user does not have to keep checking for them.

---

## 6. Medical Home

`src/screens/MedicalHome.tsx` · 155 lines

Deliberately different in feel - denser, data-forward, performance-oriented.

Hierarchy: verification banner (if unverified) -> Edge Score with weekly delta -> **Continue training** with progress bar and Resume -> daily challenge with live countdown -> leaderboard peek -> *Other tools* (Labs, Breathing, demoted).

The countdown ticks every second against midnight. The leaderboard peek shows a three-row window around the user's rank, and is replaced by a lock state when verification is incomplete.

---

## 7. Surgeon's Edge

`src/screens/Train.tsx` · 768 lines · `src/lib/training.ts` · 288 lines

Ten screens, in the blueprint's order, built on the principle of progressive commitment.

### Screen 1 - Landing
Edge Score, previous best, streak, current level, exercise catalogue, training history.

### Screen 2 - Exercise selection
Three exercises, four difficulties, expected duration, tissue layers, skill focus chips.

### Screen 3 - Sensor preparation
`probeSensors()` reports gyroscope, accelerometer and haptics as `READY` / `UNAVAILABLE` / `PERMISSION`. Lists the seven measured quantities. Shows the running platform and build type. On iOS it waits for an explicit tap, because Safari refuses motion access outside a user gesture.

### Screen 4 - Calibration
Three seconds of capture, then `computeBaseline()`:

```ts
noise    = mean(stdDev(x), stdDev(y))
micro    = mean(sampleMagnitudes)
rate     = samples / windowMs × 1000
quality  = clamp(1 - noise × 3) × min(1, rate / 20)
```

Below `CALIBRATION_MIN_QUALITY` (0.18) it fails - and the copy blames the surface, not the user: *"We couldn't get a stable baseline. That usually means the surface was moving. It is not a reflection of your technique."*

### Screen 5 - Tissue brief
`layersFor(exercise, difficulty)` generates layers with resistance scaled by difficulty (0.7× Beginner -> 1.7× Expert) and increasing hold targets.

### Screen 6 - Active training
Minimal UI by design: target ring, cursor, stability blocks, countdown. Nothing else competes for attention.

A `requestAnimationFrame` loop reads the sensor source, maps samples to normalised coordinates against the calibrated origin, and accumulates telemetry - deviation, direction reversals (counted as corrections), and jitter.

### Screen 7 - Layered resistance and the POP
Layers advance on elapsed-time thresholds, each announced by a banner and a distinct haptic. Holding within 0.09 of the target for the layer's hold duration fires:

```ts
haptics.pop()                        // Taptic notification / vibrate pattern
setPops(p => [...p, { id, x, y }])   // "PRECISION HIT" visual
```

Then the target relocates. Haptics route through `lib/platform.ts` - Capacitor Haptics on native, `navigator.vibrate` on Android web, nothing on iOS Safari (which cannot vibrate, and says so on Screen 3).

### Screen 8 - Completion
Personal result **only** - no leaderboard yet. Precision headline, four sub-scores, Edge delta, and secondary telemetry (tremor Hz, corrections, path deviation).

Scoring derives everything from captured samples:

```ts
stability   = 100 - meanJitter × 260
accuracy    = 100 - meanDeviation × 130
consistency = 100 - deviationStdDev × 190
control     = 100 - correctionsPerSecond × 22
precision   = accuracy×0.5 + stability×0.2 + hitRate×100×0.3
tremorHz    = zeroCrossings / 2 / seconds
```

### Screen 9 - Edge Score
An attributable breakdown - Stability +8, Precision +7, Consistency +5, Difficulty +4 - so the score feels earned rather than arbitrary.

### Screen 10 - Leaderboard
Only now is competition introduced. Shows places moved and a window around the user. If unverified, the score is saved and the board stays locked.

---

## 8. Scores

`src/screens/Scores.tsx` · 182 lines

Edge Score, personal best, streak, weekly ranking, skill progression averaged across sessions, and challenge history. The full leaderboard carries an explicit note that it is served from the training identity domain with no join path to health records, plus display-name control.

---

## 9. Profile and security

`src/screens/Profile.tsx` · 380 lines · `src/screens/SecurityScreens.tsx` · 428 lines

| Screen | Contents |
| --- | --- |
| Profile | Identity, experience indicator, verification status, security and privacy sections |
| Experience | Persona switch, confirmation required, step-up gated |
| Verification | Status timeline, masked credential, documents, review history, expiry |
| Sign-in and MFA | Factor management, password metadata, recovery codes, session policy |
| Devices | Active sessions, individual and bulk revocation |
| Notifications | Security events with *This was me* / *Secure my account* |
| Activity log | Filterable append-only audit trail |
| Your data | Record counts, real JSON export, download, delete |
| Where your data lives | Data-domain explainer with the no-join-path diagram |
| Consents | Five consents, required ones locked, optional ones revocable |

Detail in [03-SECURITY](03-SECURITY.md).

---

## 10. Architecture inspector

`src/components/SidePanel.tsx` · 111 lines

A desktop-only panel beside the phone frame, hidden below 1180 px and on all real devices. Shows live identity state, RBAC evaluation per permission, data-domain counts, the audit tail, and jump links.

Explicitly labelled *"Reviewer aid, not a product surface."* It exists so the architecture is observable while reviewing the UX - you can watch a permission flip from `ALLOW` to `DENY` as verification status changes.

**Remove it for production.** Delete the import and the `<SidePanel />` usages in `App.tsx`.
