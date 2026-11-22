/**
 * The Terms of Use and the Privacy Notice, as documents rather than placeholders.
 *
 * Rendered by the app's Sheet, so each document is a list of blocks: a heading and
 * a paragraph. No markdown markers - the sheet renders plain strings.
 *
 * Versioning: bump APP_TERMS_VERSION and APP_PRIVACY_VERSION whenever the wording
 * changes, and record the accepted version against the account. A consent record
 * that does not say which text was agreed to is not a consent record.
 */

export interface LegalBlock {
  heading?: string
  body: string
}

export const APP_TERMS_VERSION = '1.0'
export const APP_PRIVACY_VERSION = '1.0'
export const LEGAL_EFFECTIVE = '2 November 2026'

export const TERMS_VERSION = `Version ${APP_TERMS_VERSION} - effective ${LEGAL_EFFECTIVE}`
export const PRIVACY_VERSION = `Version ${APP_PRIVACY_VERSION} - effective ${LEGAL_EFFECTIVE}`

export const TERMS_TITLE = 'Terms of Use'
export const PRIVACY_TITLE = 'Privacy Notice'
export const HEALTH_TITLE = 'Health information consent'

export const TERMS_SECTIONS: LegalBlock[] = [
  {
    body: 'These Terms of Use govern your use of the Synaptix mobile application (the "app"). By creating an account you agree to them. If you do not agree, do not create an account and do not use the app.',
  },
  {
    heading: '1. Who we are',
    body: 'Synaptix is operated by the Synaptix team ("we", "us"). You can reach us at tarunbridge@gmail.com. Our postal and physical address is available on request, and our information officer is named in the Privacy Notice.',
  },
  {
    heading: '2. What the app is',
    body: 'Synaptix has two functions. For patients, it presents laboratory results forwarded by a laboratory of your choosing, together with reference ranges and your own trends, and it offers tools for managing health worry. For registered medical trainees it offers sensor-based training exercises that measure steadiness and hand control, scored by our servers.',
  },
  {
    heading: '3. What the app is not',
    body: 'Synaptix is not a medical device, does not diagnose any condition, does not recommend or prescribe treatment, and does not replace a consultation with a healthcare professional. A result is presented as sitting inside or outside a reference range; it is not an interpretation of your health. The training exercises are educational and are not a substitute for supervised clinical training, and no score produced by the app should be relied upon as evidence of clinical competence.',
  },
  {
    heading: '4. Eligibility and your account',
    body: 'You must be at least 18 years old and must provide a valid South African identity number, your real date of birth, and an email address you control. One identity number may hold one account. You are responsible for keeping your password and any authenticator device secure, and for all activity on your account. If you believe your account has been accessed by someone else, change your password and contact us immediately.',
  },
  {
    heading: '5. Laboratory results',
    body: 'Results reach the app only when a laboratory you have nominated forwards them against the identity number on your account. We do not verify the clinical accuracy of a result, and we are not responsible for an error in the laboratory result itself. If a result looks wrong to you, contact the laboratory that performed the test.',
  },
  {
    heading: '6. Professional accounts',
    body: 'Choosing a medical or professional role does not grant professional access. Such accounts remain unverified until a human reviewer confirms the evidence you submit against an institution or a professional register. We may request further information, decline verification, or withdraw verification if evidence is found to be false or has lapsed.',
  },
  {
    heading: '7. Acceptable use',
    body: 'You agree not to impersonate another person or use another person\'s identity or registration number; not to submit falsified documents or results; not to submit fabricated training sessions or use a device that is not being held, in order to obtain a score; not to attempt to access another person\'s information; not to interfere with the security or availability of the service; and not to use the app for any unlawful purpose.',
  },
  {
    heading: '8. Suspension and termination',
    body: 'We may suspend or close an account where these terms are breached, where evidence submitted is false, or where we are required to by law. You may close your account at any time from Profile, Your data, Delete my account. Closing an account removes your profile, your health records, your training history and your authenticator; an audit record of the deletion is retained, as described in the Privacy Notice.',
  },
  {
    heading: '9. Availability and changes',
    body: 'The app is provided as-is and without a guarantee of uninterrupted availability. We may change, add or remove features. Where a change materially affects your rights we will notify you in the app and, where the law requires it, ask you to accept revised terms.',
  },
  {
    heading: '10. Liability',
    body: 'To the maximum extent permitted by South African law, we are not liable for indirect or consequential loss arising from your use of the app, nor for clinical decisions made by you or by a healthcare professional. Nothing in these terms excludes liability that may not lawfully be excluded, including liability for death or personal injury caused by negligence, or for fraud.',
  },
  {
    heading: '11. Governing law',
    body: 'These terms are governed by the laws of the Republic of South Africa, and the courts of South Africa have jurisdiction over any dispute arising from them.',
  },
]

export const PRIVACY_SECTIONS: LegalBlock[] = [
  {
    body: 'This Privacy Notice explains what personal information Synaptix collects, why, how it is protected, and the rights you have over it. It is written to comply with the Protection of Personal Information Act 4 of 2013 ("POPIA").',
  },
  {
    heading: '1. Responsible party and information officer',
    body: 'Synaptix is the responsible party for the information described here. Our information officer can be reached at tarunbridge@gmail.com for any question, request or complaint about your personal information.',
  },
  {
    heading: '2. What we collect',
    body: 'Account information: your name, date of birth, email address, mobile number, password (stored only as an irreversible hash), and your South African identity number. Health information: laboratory results forwarded by a laboratory you nominate, breathing recordings and symptom check-ins you create. Training information: exercise sessions, the measurements taken during them, your score, and your chosen display handle. Technical information: security and audit records of actions taken on your account, and the device identifier used to deliver reminders.',
  },
  {
    heading: '3. Special personal information',
    body: 'Your identity number and your health information are special personal information under POPIA. We collect them only with your explicit consent, given separately at signup, and we use them only for the purposes set out below. Your identity number is stored as a cryptographic hash together with the last four digits; the full number is never stored in our database, so a copy of the database cannot reveal it.',
  },
  {
    heading: '4. Why we use it, and our lawful basis',
    body: 'To create and secure your account, and to prove that a contact method belongs to you - your consent and the performance of our agreement with you. To match laboratory results to the correct patient - your explicit consent, and the purpose is limited to that matching. To present your own results, trends and training history to you - your consent. To verify a professional or enrolment claim - your consent, and our legitimate interest in preventing impersonation. To keep security and audit records - our legal obligations and our legitimate interest in protecting the service. To send a daily reminder, only if you switch it on.',
  },
  {
    heading: '5. Who can see it',
    body: 'You can see your own information. A verification reviewer can see the documents and details submitted for verification, and each time a reviewer opens a document, a short-lived link is created and an audit entry naming that reviewer is written. Reviewers have no access to health records. We do not sell personal information, and we do not share it with advertisers, insurers or employers.',
  },
  {
    heading: '6. Service providers and cross-border transfer',
    body: 'We use a small number of service providers to run the app: Supabase for database and authentication, an email delivery provider for codes, and a South African SMS gateway for text messages. These providers process information on our instructions. Where a provider stores information outside South Africa, the transfer is made under POPIA section 72, on the basis that the recipient is subject to laws or binding rules that provide substantially similar protection, or with your consent.',
  },
  {
    heading: '7. How it is protected',
    body: 'Access is controlled by row level security in the database, so each record is readable only by the account that owns it, on every query rather than only at sign-in. Documents are held in private storage and are never publicly addressable. Actions on your account are recorded in an append-only audit trail that cannot be edited. Administrative access requires multi-factor authentication and is limited to named individuals.',
  },
  {
    heading: '8. How long we keep it',
    body: 'Account and health information is kept until you delete your account. Verification documents are deleted once verification is complete, unless a legal hold applies. Audit records are kept for the period required to demonstrate compliance with our legal obligations, and they are retained after an account is deleted because a record of deletion must itself be provable. Backup copies are retained for a limited period before they are overwritten.',
  },
  {
    heading: '9. Your rights',
    body: 'You have the right to be told whether we hold information about you, and to receive a copy of it; to have inaccurate information corrected; to have information deleted; to object to processing; to withdraw a consent you previously gave; and not to be subject to a decision based solely on automated processing. You can exercise most of these inside the app: your data can be exported from Profile, Your data, and your account can be deleted from the same screen. For anything else, contact the information officer. We respond within 30 days.',
  },
  {
    heading: '10. Complaints',
    body: 'If you are not satisfied with our response, you may complain to the Information Regulator of South Africa, whose details are published at inforegulator.org.za. We would prefer the opportunity to resolve it with you first.',
  },
  {
    heading: '11. Changes to this notice',
    body: 'When this notice changes materially we will notify you in the app and, where the law requires it, ask you to accept the revised version. The version you accepted is recorded against your account, together with the date.',
  },
]

export const HEALTH_SECTIONS: LegalBlock[] = [
  {
    heading: 'Processing of health information',
    body: 'You consent to Synaptix collecting and storing the laboratory results a laboratory you nominate forwards to us, the breathing recordings you make, and the symptom check-ins you complete, and to using that information only to show you your own history, trends and plain-language explanations, and to produce your own activity summary.',
  },
  {
    heading: 'Special personal information',
    body: 'Health information is special personal information under POPIA section 26. We process it on the basis of your explicit consent, for the purposes stated above only. It is not shared with your employer, an insurer, an advertiser, or any third party for their own purposes.',
  },
  {
    heading: 'Withdrawing this consent',
    body: 'You may withdraw this consent at any time in Profile, Consents, or by deleting your account. If you withdraw it, the app can no longer show your results, your trends or your history. Withdrawal does not delete audit records that we are required by law to retain, and it does not affect processing carried out before the withdrawal.',
  },
]

/** Kept for callers that just want the text. */
export function legalText(sections: LegalBlock[]): string {
  return sections.map((s) => (s.heading ? `${s.heading}\n${s.body}` : s.body)).join('\n\n')
}

export const TERMS_OF_USE = legalText(TERMS_SECTIONS)
export const PRIVACY_NOTICE = legalText(PRIVACY_SECTIONS)
export const HEALTH_CONSENT = legalText(HEALTH_SECTIONS)
