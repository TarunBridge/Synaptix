/**
 * Content screening for user-authored text.
 *
 * ── Where this applies, and where it must not ────────────────
 * Screening is applied to text that is PUBLISHED or SHOWN TO OTHERS:
 * leaderboard display names, preferred names, legal names.
 *
 * It is deliberately NOT applied to the Neutralizer's free-text symptom
 * field. That text is private clinical data written by someone who is
 * frightened or in pain, and people swear when they are frightened or in
 * pain. Rejecting "it hurts like hell" would punish distress and push the
 * user out of a safety flow. Private clinical text is never screened.
 *
 * ── The Scunthorpe problem, which is worse in a medical app ──
 * Naive substring filters break on ordinary clinical vocabulary:
 * analysis, analgesic, anal fissure, assessment, assistant, cocci,
 * therapist, specialist, titration. All are legitimate and all trip a
 * careless filter. Severe terms are therefore matched only after known-safe
 * words have been removed from the string.
 *
 * ── Production ───────────────────────────────────────────────
 * A hardcoded English list is a floor, not a solution. A South African
 * deployment needs isiZulu, isiXhosa, Afrikaans and Sesotho coverage, plus
 * a maintained service and a human appeal path. Tracked in 06-OPEN-ITEMS.
 */

import type { Role, VerificationStatus } from './types'

export type Severity = 'ok' | 'warn' | 'block'

export interface ScreenResult {
  level: Severity
  reason?: string
}

/** How strictly to screen, by where the text ends up. */
export type Policy =
  | 'public'   // leaderboard handle — visible to the cohort
  | 'display'  // preferred name — shown in app greetings
  | 'legal'    // legal name — must tolerate real surnames
  | 'private'  // clinical free text — never screened

// ── Lists ────────────────────────────────────────────────────
// Severe: blocked even when embedded inside another word.
const SEVERE = [
  'fuck', 'fuk', 'fck', 'fock', 'phuck', 'fux',
  'cunt', 'knt',
  'nigger', 'nigga', 'faggot', 'fagot', 'retard', 'rape', 'rapist',
  'paedo', 'pedo', 'kaffir', 'kaffer', 'coon', 'wetback', 'tranny',
  'chink', 'spastic', 'molest',
]

// Moderate: blocked as whole words only.
const MODERATE = [
  'shit', 'bitch', 'bastard', 'wanker', 'prick', 'twat', 'slut', 'whore',
  'dick', 'cock', 'penis', 'vagina', 'boob', 'tit', 'arse', 'ass', 'piss',
  'poes', 'doos', 'naai', 'moer',
]

// Mild: warned about, not blocked.
const MILD = ['damn', 'crap', 'hell', 'bloody', 'bugger']

/**
 * Clinical and everyday words that contain a flagged substring.
 * Removed before the embedded-match pass so they can never trigger it.
 */
const SAFE_WORDS = [
  // clinical
  'analysis', 'analyses', 'analyst', 'analytic', 'analytical', 'analyse', 'analyze',
  'analgesic', 'analgesia', 'anal', 'anaphylaxis', 'anatomy', 'anaemia', 'anemia',
  'assess', 'assessment', 'assist', 'assistant', 'assisted', 'assay', 'assays',
  'cocci', 'coccus', 'coccyx', 'cochlea', 'cocaine',
  'titration', 'titrate', 'titre', 'titer', 'constitution', 'institute', 'institution',
  'therapist', 'therapeutic', 'therapy', 'specialist', 'physiotherapist',
  'classification', 'class', 'classic', 'clinical', 'clinician',
  'diagnosis', 'prognosis', 'prescription', 'prescribe',
  'scrape', 'grape', 'therapist', 'drape', 'draped',
  'shiitake', 'circumcision', 'dictation', 'predict', 'dictionary',
  // names and places
  'scunthorpe', 'penistone', 'sussex', 'essex', 'middlesex', 'lightwater',
  'assassin', 'bass', 'pass', 'passage', 'compass', 'grass', 'glass', 'brass',
  'mass', 'massive', 'embassy', 'harass', 'canvass', 'cassette', 'classroom',
  'cockpit', 'cocktail', 'peacock', 'hancock', 'hitchcock', 'butter', 'button',
  'mishit', 'titles', 'title', 'entitle', 'competitive', 'repetitive',
]

/** Reserved terms — nobody may present as Synaptix or as staff. */
const RESERVED = [
  'synaptix', 'admin', 'administrator', 'official', 'support', 'moderator',
  'staff', 'system', 'root', 'help desk', 'helpdesk', 'security',
]

/** Clinical titles. Blocked unless the account is verified to hold one. */
const TITLES = [
  'dr', 'doctor', 'prof', 'professor', 'nurse', 'sister', 'matron',
  'surgeon', 'consultant', 'registrar', 'physician', 'specialist',
]

// ── Normalisation ────────────────────────────────────────────
const LEET: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b',
  '@': 'a', '$': 's', '!': 'i', '|': 'l', '+': 't', '(': 'c',
}

/** Collapses evasion tactics: diacritics, leetspeak, padding, repeats. */
export function normalise(input: string): string {
  let v = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')          // strip accents
  v = v.replace(/[013457@$!|+(]/g, (c) => LEET[c] ?? c)
  v = v.replace(/[^a-z\s]/g, '')              // drop punctuation used as padding
  v = v.replace(/(.)\1{2,}/g, '$1$1')          // fuuuuck → fuuck
  return v.replace(/\s+/g, ' ').trim()
}

/**
 * Fully collapses runs of the same letter. Checked in addition to the normal
 * form so padded spellings (fuuuuck, shhhiiit) cannot slip past, while the
 * normal form still protects genuine doubles (assess, jelly, Cassidy).
 */
function skeleton(v: string): string {
  return v.replace(/(.)\1+/g, '$1')
}

function words(v: string): string[] {
  return v.split(' ').filter(Boolean)
}

/** Removes known-safe words so embedded matching cannot fire on them. */
function stripSafe(v: string): string {
  let out = v
  for (const safe of SAFE_WORDS) out = out.split(safe).join(' ')
  return out
}

// ── Screening ────────────────────────────────────────────────
export interface ScreenContext {
  role?: Role
  verification?: VerificationStatus
}

export function screenText(
  raw: string,
  policy: Policy,
  ctx: ScreenContext = {},
): ScreenResult {
  if (policy === 'private') return { level: 'ok' }

  const value = raw.trim()
  if (!value) return { level: 'ok' }

  const norm = normalise(value)
  if (!norm) return { level: 'ok' }
  const tokens = words(norm)
  const collapsed = norm.replace(/\s/g, '')

  // 1. Severe — embedded match, after safe words are removed. Both the
  //    normal form and the fully-collapsed skeleton are checked, so padding
  //    letters cannot be used to evade.
  const hunting = stripSafe(collapsed)
  const huntingSkeleton = stripSafe(skeleton(collapsed))
  for (const term of SEVERE) {
    if (hunting.includes(term) || huntingSkeleton.includes(skeleton(term))) {
      return { level: 'block', reason: 'Please choose different wording.' }
    }
  }

  // 2. Moderate — whole words only.
  for (const term of MODERATE) {
    if (tokens.includes(term)) {
      return { level: 'block', reason: 'Please choose different wording.' }
    }
  }

  // 3. Reserved identities — never allowed anywhere.
  for (const term of RESERVED) {
    if (norm === term || tokens.includes(term.replace(' ', ''))) {
      return { level: 'block', reason: `"${term}" is reserved and cannot be used.` }
    }
  }

  // 4. Clinical titles — only for accounts verified to hold them.
  //    §6: a medical student must never be represented as a licensed doctor.
  if (policy === 'public' || policy === 'display') {
    const verified = ctx.verification === 'PROFESSIONAL_VERIFIED'
    const licensed = ctx.role === 'DOCTOR' || ctx.role === 'NURSE' || ctx.role === 'ALLIED_HEALTH'
    if (!(verified && licensed)) {
      for (const t of TITLES) {
        if (tokens.includes(t)) {
          return {
            level: 'block',
            reason: `Clinical titles can only be used once your registration is verified.`,
          }
        }
      }
    }
  }

  // 5. Mild — allowed, but flagged for public-facing text.
  for (const term of MILD) {
    if (tokens.includes(term)) {
      return policy === 'public'
        ? { level: 'warn', reason: 'This may read as informal to your cohort.' }
        : { level: 'ok' }
    }
  }

  // 6. Legal names get nothing further — real surnames are not our business.
  if (policy === 'legal') return { level: 'ok' }

  // 7. Gibberish guard for public handles only.
  if (policy === 'public') {
    if (!/[aeiou]/.test(collapsed) && collapsed.length > 5) {
      return { level: 'warn', reason: 'That may be hard for others to read.' }
    }
  }

  return { level: 'ok' }
}

/** Convenience: does this value block submission under the given policy? */
export function isBlocked(raw: string, policy: Policy, ctx?: ScreenContext): boolean {
  return screenText(raw, policy, ctx).level === 'block'
}
