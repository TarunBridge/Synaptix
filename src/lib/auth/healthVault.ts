// ─────────────────────────────────────────────────────────────
// The health vault, read from the database.
//
// WHY THIS FILE EXISTS
//   The vault screens read a local list in the app's store, and nothing ever
//   fetched health.lab_panels, health.breathing_recordings or
//   health.symptom_checkins. So a result that existed in Postgres - whether
//   pushed by a laboratory integration or written by the demo seed - appeared
//   nowhere on the phone, and a seeded patient account opened on an empty vault.
//
//   Migration 0017 adds public.my_health_vault(), which returns the caller's own
//   rows as three JSON arrays. It is SECURITY DEFINER and in the public schema,
//   so it needs neither an RLS policy for the client nor the `health` schema
//   exposed in the API settings.
//
// WHAT THIS DOES NOT DO
//   It never writes. Laboratory results arrive from a laboratory; the app reads
//   them. Local symptom check-ins and breathing recordings that were made on the
//   device are kept and merged, because those genuinely originate here.
// ─────────────────────────────────────────────────────────────

import { getSupabase } from '../supabase'
import type {
  Analyte, BreathingRecord, LabPanel, SafetyGateResult, SymptomEntry,
} from '../types'

interface VaultRow {
  panels: unknown
  breathing: unknown
  symptoms: unknown
}

const asArray = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? (v as Record<string, unknown>[]) : []

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}

function toAnalytes(payload: Record<string, unknown>): Analyte[] {
  return asArray(payload.analytes).map((a) => ({
    name: String(a.name ?? 'Result'),
    value: num(a.value),
    unit: String(a.unit ?? ''),
    refLow: num(a.refLow),
    refHigh: num(a.refHigh, num(a.refLow)),
  }))
}

/** The pattern label the breathing screens expect, from whatever was stored. */
function patternLabel(raw: unknown, regularity: number): BreathingRecord['patternLabel'] {
  const text = String(raw ?? '').toLowerCase()
  if (text.includes('repeat')) return 'Worth repeating'
  if (text.includes('irregular')) return 'Slightly irregular'
  if (regularity < 0.6) return 'Worth repeating'
  if (regularity < 0.8) return 'Slightly irregular'
  return 'Typical pattern'
}

function toGate(raw: unknown): SafetyGateResult {
  const g = (raw ?? {}) as Record<string, unknown>
  const severity = String(g.severity ?? 'NONE')
  const safeSeverity: SafetyGateResult['severity'] =
    severity === 'URGENT' || severity === 'MONITOR' ? severity : 'NONE'
  return {
    triggered: !!g.triggered,
    reasons: asArray(g.reasons).map((r) => String(r)),
    severity: safeSeverity,
  }
}

export interface HealthVault {
  labs: LabPanel[]
  breathing: BreathingRecord[]
  symptoms: SymptomEntry[]
}

/**
 * The signed-in account's vault.
 *
 * Throws rather than returning empty when the read fails, so the caller can tell
 * "nothing in the vault" from "the vault could not be read" - mixing those two
 * up is what made the Train tab show a score of 0 in an earlier release.
 */
export async function fetchHealthVault(limit = 50): Promise<HealthVault> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('my_health_vault', { p_limit: limit })
  if (error) throw new Error(error.message)

  const row = (Array.isArray(data) ? data[0] : data) as VaultRow | undefined

  const labs: LabPanel[] = asArray(row?.panels).map((p) => {
    const payload = (p.payload ?? {}) as Record<string, unknown>
    const collectedAt = new Date(String(p.collectedAt)).getTime()
    return {
      panelId: String(p.id),
      name: String(p.name ?? 'Results'),
      collectedAt,
      reviewedAt: collectedAt,
      analytes: toAnalytes(payload),
    }
  })

  const breathing: BreathingRecord[] = asArray(row?.breathing).map((b) => {
    const payload = (b.payload ?? {}) as Record<string, unknown>
    // regularity is optional in the payload: an older row or the demo seed may
    // not carry it, in which case the pattern string decides the label.
    const regularity = num(payload.regularity, 0.85)
    return {
      recordId: String(b.id),
      recordedAt: new Date(String(b.recordedAt)).getTime(),
      durationSec: num(payload.durationSec, 60),
      breathsPerMin: num(payload.breathsPerMin),
      regularity,
      patternLabel: patternLabel(payload.pattern, regularity),
    }
  })

  const symptoms: SymptomEntry[] = asArray(row?.symptoms).map((s) => {
    const payload = (s.payload ?? {}) as Record<string, unknown>
    const onset = String(payload.onset ?? 'TODAY')
    const safeOnset: SymptomEntry['onset'] =
      onset === 'JUST_NOW' || onset === 'FEW_DAYS' || onset === 'LONGER' ? onset : 'TODAY'
    const outcome = String(payload.outcome ?? '')
    const safeOutcome: SymptomEntry['outcome'] =
      outcome === 'ESCALATED' || outcome === 'ABANDONED' ? outcome : 'REASSURED'
    return {
      entryId: String(s.id),
      createdAt: new Date(String(s.recordedAt)).getTime(),
      symptoms: asArray(payload.symptoms).map((x) => String(x)),
      onset: safeOnset,
      intensity: num(payload.intensity, 5),
      freeText: payload.freeText ? String(payload.freeText) : undefined,
      safetyGate: toGate(payload.safetyGate),
      outcome: safeOutcome,
      resolvedWithoutEscalation: safeOutcome === 'REASSURED',
    }
  })

  return { labs, breathing, symptoms }
}
