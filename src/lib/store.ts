import type {
  AppState, AuditEvent, AuditRecord, BreathingRecord, LabPanel,
  SecurityNotification, Session, SymptomEntry, TrainingSession,
} from './types'

const KEY = 'synaptix.state.v1'

export const emptyState: AppState = {
  auth: null,
  identity: null,
  professional: null,
  sessions: [],
  health: { labs: [], breathing: [], symptoms: [] },
  training: { identity: null, sessions: [] },
  audit: [],
  notifications: [],
  authenticated: false,
  onboardingComplete: false,
}

type Listener = (s: AppState) => void

class Store {
  private state: AppState = emptyState
  private listeners = new Set<Listener>()

  constructor() {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) this.state = { ...emptyState, ...JSON.parse(raw) }
    } catch { /* corrupt state → start clean */ }
  }

  get(): AppState { return this.state }

  subscribe = (fn: Listener) => {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  getSnapshot = () => this.state

  set(updater: (s: AppState) => AppState) {
    this.state = updater(this.state)
    try { localStorage.setItem(KEY, JSON.stringify(this.state)) } catch { /* quota */ }
    this.listeners.forEach((l) => l(this.state))
  }

  reset() {
    localStorage.removeItem(KEY)
    this.set(() => structuredClone(emptyState))
  }
}

export const store = new Store()

// ── Audit helper (§20) ───────────────────────────────────────
export function deviceLabel(): string {
  const ua = navigator.userAgent
  if (/iPhone|iPad/.test(ua)) return 'iPhone'
  if (/Android/.test(ua)) return 'Android'
  if (/Mac/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows PC'
  return 'Unknown device'
}

export function audit(
  event: AuditEvent,
  result: AuditRecord['result'] = 'SUCCESS',
  detail?: string,
) {
  store.set((s) => {
    const rec: AuditRecord = {
      id: crypto.randomUUID(),
      userId: s.identity?.userId ?? 'anonymous',
      event,
      at: Date.now(),
      device: deviceLabel(),
      result,
      detail,
    }
    // Append-only. The UI never exposes a delete path.
    return { ...s, audit: [rec, ...s.audit].slice(0, 500) }
  })
}

export function notify(n: Omit<SecurityNotification, 'id' | 'at' | 'acknowledged'>) {
  store.set((s) => ({
    ...s,
    notifications: [
      { ...n, id: crypto.randomUUID(), at: Date.now(), acknowledged: false },
      ...s.notifications,
    ].slice(0, 50),
  }))
}

export function touchSession() {
  store.set((s) => ({
    ...s,
    sessions: s.sessions.map((x) =>
      x.current ? { ...x, lastActiveAt: Date.now() } : x,
    ),
  }))
}

export function markStepUp() {
  store.set((s) => ({
    ...s,
    sessions: s.sessions.map((x) => (x.current ? { ...x, lastStepUpAt: Date.now() } : x)),
  }))
}

export function currentSession(s: AppState): Session | undefined {
  return s.sessions.find((x) => x.current && !x.revoked)
}

// ── Seeded demo data ─────────────────────────────────────────
// Clearly-fictional values so nothing reads as a real clinical result.
const day = 864e5

export function seedHealth(): AppState['health'] {
  const now = Date.now()
  const labs: LabPanel[] = [
    {
      panelId: 'panel-blood',
      name: 'Blood Work',
      collectedAt: now - 2 * day,
      reviewedAt: now - 2 * day,
      analytes: [
        { name: 'Haemoglobin', value: 14.2, unit: 'g/dL', refLow: 13.0, refHigh: 17.0 },
        { name: 'White cell count', value: 6.4, unit: '10⁹/L', refLow: 4.0, refHigh: 11.0 },
        { name: 'Platelets', value: 254, unit: '10⁹/L', refLow: 150, refHigh: 400 },
        { name: 'Sodium', value: 139, unit: 'mmol/L', refLow: 135, refHigh: 145 },
        { name: 'Potassium', value: 4.1, unit: 'mmol/L', refLow: 3.5, refHigh: 5.1 },
        { name: 'Creatinine', value: 82, unit: 'µmol/L', refLow: 60, refHigh: 110 },
        {
          name: 'Vitamin D', value: 21, unit: 'ng/mL', refLow: 30, refHigh: 100,
          note: 'Slightly below the usual range. Common, and often discussed at a routine visit.',
        },
        {
          name: 'Ferritin', value: 18, unit: 'µg/L', refLow: 30, refHigh: 300,
          note: 'A little under the usual range. Worth mentioning at your next appointment.',
        },
      ],
    },
    {
      panelId: 'panel-lipids',
      name: 'Lipid Panel',
      collectedAt: now - 41 * day,
      reviewedAt: now - 40 * day,
      analytes: [
        { name: 'Total cholesterol', value: 4.6, unit: 'mmol/L', refLow: 0, refHigh: 5.2 },
        { name: 'HDL', value: 1.4, unit: 'mmol/L', refLow: 1.0, refHigh: 2.5 },
        { name: 'LDL', value: 2.7, unit: 'mmol/L', refLow: 0, refHigh: 3.4 },
        { name: 'Triglycerides', value: 1.1, unit: 'mmol/L', refLow: 0, refHigh: 1.7 },
      ],
    },
  ]

  const breathing: BreathingRecord[] = [
    { recordId: 'b1', recordedAt: now - 4 * 36e5, durationSec: 30, breathsPerMin: 14, regularity: 0.92, patternLabel: 'Typical pattern' },
    { recordId: 'b2', recordedAt: now - 3 * day, durationSec: 30, breathsPerMin: 15, regularity: 0.88, patternLabel: 'Typical pattern' },
    { recordId: 'b3', recordedAt: now - 9 * day, durationSec: 30, breathsPerMin: 17, regularity: 0.74, patternLabel: 'Slightly irregular' },
    { recordId: 'b4', recordedAt: now - 16 * day, durationSec: 30, breathsPerMin: 14, regularity: 0.9, patternLabel: 'Typical pattern' },
  ]

  const symptoms: SymptomEntry[] = [
    {
      entryId: 's1', createdAt: now - 11 * day, symptoms: ['Chest sensation'],
      onset: 'TODAY', intensity: 5,
      safetyGate: { triggered: false, reasons: [], severity: 'NONE' },
      outcome: 'REASSURED', resolvedWithoutEscalation: true,
    },
    {
      entryId: 's2', createdAt: now - 26 * day, symptoms: ['Heart racing', 'Dizziness'],
      onset: 'JUST_NOW', intensity: 6,
      safetyGate: { triggered: false, reasons: [], severity: 'NONE' },
      outcome: 'REASSURED', resolvedWithoutEscalation: true,
    },
  ]

  return { labs, breathing, symptoms }
}

export function seedTraining(handle: string): AppState['training'] {
  const now = Date.now()
  const sessions: TrainingSession[] = [
    {
      sessionId: 't1', trainingUserId: 'tu-1', exerciseId: 'layered-resistance',
      startedAt: now - 1 * day, completedAt: now - 1 * day + 24e4, level: 4, layersCleared: 3,
      metrics: { stability: 91, accuracy: 86, control: 88, consistency: 84, precision: 87, tremorHz: 8.4, corrections: 11, pathDeviation: 2.4 },
      edgeDelta: 18,
      breakdown: [ { label: 'Stability', value: 6 }, { label: 'Precision', value: 5 }, { label: 'Consistency', value: 4 }, { label: 'Difficulty', value: 3 } ],
    },
    {
      sessionId: 't2', trainingUserId: 'tu-1', exerciseId: 'suture-path',
      startedAt: now - 3 * day, completedAt: now - 3 * day + 18e4, level: 3, layersCleared: 4,
      metrics: { stability: 88, accuracy: 90, control: 85, consistency: 82, precision: 86, tremorHz: 9.1, corrections: 14, pathDeviation: 2.9 },
      edgeDelta: 15,
      breakdown: [ { label: 'Stability', value: 4 }, { label: 'Precision', value: 6 }, { label: 'Consistency', value: 3 }, { label: 'Difficulty', value: 2 } ],
    },
  ]
  return {
    identity: {
      trainingUserId: 'tu-1',
      handle,
      cohort: 'MBChB IV — Cohort B',
      edgeScore: 823,
      streakDays: 6,
      personalBest: 91,
    },
    sessions,
  }
}
