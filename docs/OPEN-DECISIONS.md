# Decisions still open

This is the list of questions that need an answer from someone who is not me:
clinical sign-off, legal classification, vendors, staffing. It used to sit in the
README, where it read as a product document and made the repository look
incomplete to anyone opening it cold. The README describes what the software does;
this file records what the software is waiting on.

Every item also appears in the app itself as an amber note on the screen it
affects, so nothing goes missing between this file and the build.

## Clinical governance - blocking

1. Authorship and sign-off of the red-flag rule set (`src/lib/safety.ts`). The
   current rules are illustrative scaffolding.
2. Sign-off on the "when to seek help" reference list and the interpretive lab
   wording.
3. Whether any probability band is clinically validated for this population. If
   not, ship language only and delete the bars.
4. Regulatory classification of the breathing analysis feature, and of the
   Neutralizer itself.
5. Review dates on every educational article.

## Identity and verification

6. Identity-verification vendor, and the biometric-data processing agreement
   under POPIA.
7. Whether a lawful, contracted verification route into the HPCSA / SANC
   registers exists, or whether a human review desk staffs this at launch.
   Legal sign-off is required before any registry integration.
8. The confirmed professional-category list, and the board each maps to.
9. The authoritative institution list, and which universities will confirm
   enrolment directly.
10. An OCR or extraction vendor for comparing document fields against submitted
    details. The reviewer reads uploaded documents by eye; the on-device reader
    was built and then removed, because a reviewer deciding a real application
    should be looking at the document.
11. The verification SLA to display, who staffs the queue, and the appeal path
    for rejections.

## Security and platform

12. ~~Managed identity platform.~~ Resolved - Supabase (GoTrue). `lib/crypto.ts`
    and `lib/app.ts` are now adapters, with demo mode retained behind
    `VITE_AUTH_MODE`.
13. ~~Server-side Argon2id parameters.~~ Resolved - hashing is Supabase's,
    server-side.
14. Transactional email - Resend over SMTP, currently on the shared
    `onboarding@resend.dev` sender, which only delivers to the account owner and
    is filed as spam. A verified domain is still needed. The SMS provider is
    still open.
15. WebAuthn relying-party ID and origin; TOTP issuer name.
16. Credential storage bucket, KMS key, and the retention period agreed with
    legal.
17. Audit-log shipping target (WORM store or SIEM), retention period, and which
    events page on-call.
18. Recovery SLA, manual-review staffing, and the fraud thresholds that force
    review.

## Legal and compliance

19. POPIA versus HIPAA applicability analysis. HIPAA is a United States
    framework whose application depends on the entities involved; a South
    African deployment needs its own analysis covering consent, cross-border
    transfer basis, retention and breach handling.
20. The legal entity operating Synaptix, and the Information Officer's details.
21. Versioned Terms, Privacy Notice and health-information consent wording, with
    the version recorded against each acceptance.
22. Data-subject request workflow, statutory response deadline, and what
    "delete" means under a legal hold.

## Product and content

23. Real lab ingestion - an HL7/FHIR feed or a lab partner API - plus reference
    ranges by assay, age band and sex.
24. The exercise catalogue, difficulty curves and curriculum mapping.
25. The final Edge Score formula, its normalisation across device classes, and
    validation that it correlates with anything meaningful.
26. Whether the Edge Score is ever shared with an institution, and whether
    instructors see individual trainee scores.
27. Cohort definitions, ranking reset cadence, and display-name moderation rules.
28. Who authors monitoring recommendations - the app, the user, or their
    clinician.
29. Native sensor sampling rates, and a calibration profile per supported device
    class.
30. Emergency numbers and care pathways per launch market; the nearest-facility
    data source; whether Synaptix stores an emergency contact.
31. Logo asset and product-name lock-up.
