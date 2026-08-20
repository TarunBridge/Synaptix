// ─────────────────────────────────────────────────────────────
// Safety Gate (Flow B, Screen 3)
//
// CLINICAL NOTE ───────────────────────────────────────────────
// The rules below are ILLUSTRATIVE SCAFFOLDING. Before any real
// deployment these must be authored, reviewed and signed off by a
// qualified clinical governance team, versioned, and regression
// tested. The reassurance engine must NEVER be able to override a
// triggered gate.
// ─────────────────────────────────────────────────────────────

import type { SafetyGateResult, SymptomEntry } from './types'

export const SYMPTOM_OPTIONS = [
  'Headache',
  'Chest sensation',
  'Shortness of breath',
  'Heart racing',
  'Dizziness',
  'Stomach discomfort',
  'Other',
] as const

/** Follow-up red-flag qualifiers, surfaced conditionally per symptom. */
export const RED_FLAG_QUESTIONS: Record<string, { id: string; label: string }[]> = {
  'Chest sensation': [
    { id: 'crushing', label: 'Crushing or severe pressure in the chest' },
    { id: 'radiating', label: 'Pain spreading to the arm, jaw, neck or back' },
    { id: 'sweating', label: 'Cold sweat, nausea or a sense of dread with it' },
  ],
  'Shortness of breath': [
    { id: 'severe_sob', label: 'Struggling to speak a full sentence' },
    { id: 'blue', label: 'Lips or fingertips looking blue or grey' },
    { id: 'sudden_sob', label: 'Came on suddenly and severely' },
  ],
  Headache: [
    { id: 'thunderclap', label: 'Worst headache of your life, sudden onset' },
    { id: 'neuro', label: 'Weakness, numbness, or trouble speaking or seeing' },
    { id: 'neck_fever', label: 'Stiff neck with a fever or a rash' },
  ],
  Dizziness: [
    { id: 'fainted', label: 'You fainted or nearly fainted' },
    { id: 'neuro_diz', label: 'Face drooping, arm weakness or slurred speech' },
  ],
  'Heart racing': [
    { id: 'collapse', label: 'Fainting or collapsing with it' },
    { id: 'chest_pain_hr', label: 'Chest pain alongside it' },
  ],
  'Stomach discomfort': [
    { id: 'blood', label: 'Vomiting blood, or black tarry stools' },
    { id: 'rigid', label: 'Severe, rigid, board-like abdominal pain' },
  ],
  Other: [
    { id: 'allergic', label: 'Swelling of the lips, tongue or throat' },
    { id: 'unresponsive', label: 'Confusion or difficulty staying awake' },
  ],
}

const URGENT_LABELS: Record<string, string> = {
  crushing: 'Severe chest pressure',
  radiating: 'Chest pain radiating to arm, jaw or back',
  sweating: 'Chest symptoms with cold sweat or nausea',
  severe_sob: 'Severe difficulty breathing',
  blue: 'Signs of low oxygen',
  sudden_sob: 'Sudden severe breathlessness',
  thunderclap: 'Sudden worst-ever headache',
  neuro: 'Sudden neurological deficit',
  neck_fever: 'Headache with stiff neck and fever',
  fainted: 'Fainting episode',
  neuro_diz: 'Possible stroke signs',
  collapse: 'Palpitations with collapse',
  chest_pain_hr: 'Palpitations with chest pain',
  blood: 'Gastrointestinal bleeding',
  rigid: 'Acute abdomen',
  allergic: 'Possible severe allergic reaction',
  unresponsive: 'Reduced level of consciousness',
}

export interface GateInput {
  symptoms: string[]
  flags: string[]
  intensity: number
  onset: SymptomEntry['onset']
}

export function runSafetyGate(input: GateInput): SafetyGateResult {
  const reasons = input.flags.filter((f) => URGENT_LABELS[f]).map((f) => URGENT_LABELS[f])

  if (reasons.length > 0) {
    return { triggered: true, reasons, severity: 'URGENT' }
  }

  // Non-red-flag escalation heuristics → monitoring, not emergency.
  const monitor: string[] = []
  if (input.intensity >= 8) monitor.push('You rated this as very intense')
  if (input.onset === 'LONGER' && input.intensity >= 5)
    monitor.push('Symptoms have been present for a while')
  if (input.symptoms.length >= 4) monitor.push('Several symptoms reported together')

  if (monitor.length > 0) {
    return { triggered: false, reasons: monitor, severity: 'MONITOR' }
  }
  return { triggered: false, reasons: [], severity: 'NONE' }
}

// ── Reassurance cooldown (§4.2) ──────────────────────────────
export const COOLDOWN_MS = 6 * 60 * 60 * 1000 // 6 hours

export interface CooldownState {
  active: boolean
  previous?: SymptomEntry
  hoursAgo: number
  checksLast7Days: number
  unchanged: string[]
  changed: string[]
}

export function evaluateCooldown(
  history: SymptomEntry[],
  symptoms: string[],
  intensity: number,
): CooldownState {
  const now = Date.now()
  const week = history.filter((e) => now - e.createdAt < 7 * 864e5)
  const overlapping = history
    .filter((e) => e.symptoms.some((s) => symptoms.includes(s)))
    .sort((a, b) => b.createdAt - a.createdAt)
  const previous = overlapping[0]
  if (!previous) {
    return { active: false, hoursAgo: 0, checksLast7Days: week.length, unchanged: [], changed: [] }
  }
  const delta = now - previous.createdAt
  const changed: string[] = []
  const unchanged: string[] = []
  const dInt = intensity - previous.intensity
  if (Math.abs(dInt) >= 2)
    changed.push(`Intensity moved from ${previous.intensity} to ${intensity}`)
  else unchanged.push(`Intensity is about the same (${previous.intensity} → ${intensity})`)

  const newSymptoms = symptoms.filter((s) => !previous.symptoms.includes(s))
  if (newSymptoms.length) changed.push(`New: ${newSymptoms.join(', ')}`)
  else unchanged.push('No new symptoms since last time')

  if (previous.safetyGate.severity === 'NONE') unchanged.push('No safety signal was found before')

  return {
    active: delta < COOLDOWN_MS,
    previous,
    hoursAgo: Math.max(1, Math.round(delta / 36e5)),
    checksLast7Days: week.length,
    unchanged,
    changed,
  }
}

// ── Reassurance engine (Flow B, Screens 4–6) ─────────────────
// Pipeline: Normalisation → Temporal trend → Local clustering →
// Historical context → Evidence context → Safety rules → Response.

export interface ReassuranceResult {
  headline: string
  body: string
  because: string[]
  bands: { label: string; weight: number; tone: 'calm' | 'watch' | 'urgent' }[]
  mostConsistentWith: string
  lessConsistentWith: string
  whatWouldChangeThis: string[]
  disclaimer: string
}

export function buildReassurance(
  input: GateInput,
  history: SymptomEntry[],
): ReassuranceResult {
  const prior = history.filter((e) => e.symptoms.some((s) => input.symptoms.includes(s)))
  const resolved = prior.filter((e) => e.resolvedWithoutEscalation).length
  const monitor = input.intensity >= 7 || input.onset === 'LONGER'

  const because: string[] = []
  if (prior.length)
    because.push(`Similar sensations appeared ${prior.length} time${prior.length > 1 ? 's' : ''} before`)
  if (resolved) because.push('They resolved without escalation')
  because.push('No new high-risk pattern was identified')
  because.push('The pattern has remained relatively stable')

  const changeSigns = input.symptoms.flatMap((s) =>
    (RED_FLAG_QUESTIONS[s] ?? []).map((q) => q.label),
  )

  return {
    headline: 'What your pattern suggests',
    body: monitor
      ? 'Your recent entries show a pattern that is worth keeping an eye on, but it does not match a clear medical emergency.'
      : 'Your recent entries show a pattern that is more consistent with common, non-specific causes than with a clear medical emergency.',
    because,
    bands: [
      { label: 'Common / lower-concern pattern', weight: monitor ? 0.62 : 0.86, tone: 'calm' },
      { label: 'Worth monitoring', weight: monitor ? 0.34 : 0.14, tone: 'watch' },
      { label: 'Urgent pattern detected', weight: 0, tone: 'urgent' },
    ],
    mostConsistentWith: 'common / benign patterns',
    lessConsistentWith: 'high-risk patterns',
    whatWouldChangeThis: changeSigns.slice(0, 4).length
      ? changeSigns.slice(0, 4)
      : ['A sudden, severe change', 'Fainting or collapse', 'New neurological symptoms'],
    disclaimer:
      'This does not diagnose the cause. If symptoms persist, worsen, or concern you, speak with a healthcare professional.',
  }
}
