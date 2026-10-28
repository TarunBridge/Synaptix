/**
 * Short, readable legal texts for presentation.
 * Not a law-firm draft - marked as draft, versioned, and ready to replace.
 * Keep under 400 words each so a sheet is actually readable on a phone.
 */

export const TERMS_VERSION = '0.1-draft — 28 Oct 2026'
export const PRIVACY_VERSION = '0.1-draft — 28 Oct 2026'

export const TERMS_OF_USE = `
**Synaptix — Terms of Use (${TERMS_VERSION})**

**1. What Synaptix is**
Synaptix explains information you already have (lab results forwarded by your chosen lab linked to your SA ID, and measurements you record) and provides training drills for medical students. It does not diagnose, prescribe, or replace a healthcare professional.

**2. Lab results**
Your lab sends results to Synaptix only when the SA ID on the request matches the SA ID on your account. Synaptix shows where a value sits against a reference range and never what it means — that line keeps Synaptix out of the medical-device class.

**3. Your account**
You must provide a valid SA ID, a real date of birth, and control of the email you verify. Professional features stay locked (PENDING) until a human reviewer verifies your evidence. One ID hash = one account.

**4. Acceptable use**
Do not share accounts, submit false documents, or attempt to raise your Edge Score with fabricated sessions or flat-phone tricks. The server refuses impossible scores and the review desk can suspend.

**5. Liability and law**
Provided as-is for demonstration and evaluation. South African law applies. For questions contact tarunbridge@gmail.com.
`

export const PRIVACY_NOTICE = `
**Synaptix — Privacy Notice (${PRIVACY_VERSION}) — POPIA aligned**

**Who we are:** Synaptix (demo deployment, ZA) — contact tarunbridge@gmail.com.

**What we collect and why:**
- SA ID (stored as SHA-256 hash + last-4 only) to link you to the correct lab.
- Date of birth to apply correct reference ranges and to cross-check the ID.
- Email, phone, documents you upload — to verify identity and deliver codes.
- Health panels, breathing and symptom check-ins — to show your own trends.
- Training telemetry and Edge Score — pseudonymous on leaderboards.

**Legal basis:** Your explicit consent given at signup, separable per item and revocable in Profile → Consents.

**Who sees it:** Only you. Reviewers see only the evidence for open applications via 2-minute signed links, each view audited. No advertiser or insurer access.

**How long:** Until you delete your account (Profile → Reset prototype data calls erase_my_account(), cascades through MFA), or until the legal hold expires for audit events.

**Your rights:** Access, correction, deletion, objection. POPIA Information Officer: tarunbridge@gmail.com.
`

export const HEALTH_CONSENT = `
**Processing of health information**

You consent to Synaptix storing the lab panels your chosen lab forwards, the breathing recordings and symptom check-ins you create, and using them only to show you your own history, trends and educational explanations.

You can withdraw this in Profile → Consents, but Synaptix cannot show past trends without it. Withdrawing does not delete audit history required by law.
`
