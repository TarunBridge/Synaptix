// ─────────────────────────────────────────────────────────────
// Supervisor adapter - the doctor's view of the training cohort.
//
// THE BOUNDARY IS THE DATABASE, NOT THIS FILE.
//   training.is_supervisor() decides who may call these three functions, and
//   migration 0015 re-checks it inside every one of them. If somebody patched
//   the screen to draw the list for a patient, the RPC would still raise
//   "supervisor tools need a verified doctor account" and nothing would load.
//
// WHAT A SUPERVISOR CAN SEE
//   A pseudonymous handle, a drill, five metrics and a timestamp. There is no
//   user id in the projection, no name, no institution and no route from
//   here to a health record. That is the point of the training domain.
// ─────────────────────────────────────────────────────────────

import { getSupabase } from '../supabase'

export interface RunMetrics {
  stability: number
  accuracy: number
  control: number
  consistency: number
  precision: number
  tremorHz: number
  corrections: number
  pathDeviation: number
}

export interface SupervisorRun {
  sessionId: string
  handle: string
  exercise: string
  difficulty: string
  score: number
  layersCleared: number
  startedAt: number
  metrics: RunMetrics
  noteCount: number
  isYou: boolean
}

export interface CoachNote {
  noteId: string
  note: string
  authorHandle: string
  exercise: string
  sessionStarted: number
  createdAt: number
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0) || 0)

/** Recent runs across the board, newest first. Refused for anyone not a verified doctor. */
export async function recentRuns(limit = 30): Promise<SupervisorRun[]> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('supervisor_recent_runs', { p_limit: limit })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    sessionId: String(r.session_id),
    handle: String(r.handle),
    exercise: String(r.exercise ?? 'unknown'),
    difficulty: String(r.difficulty ?? 'Unknown'),
    score: num(r.score),
    layersCleared: num(r.layers_cleared),
    startedAt: new Date(String(r.started_at)).getTime(),
    metrics: {
      stability: num(r.stability),
      accuracy: num(r.accuracy),
      control: num(r.control),
      consistency: num(r.consistency),
      precision: num(r.precision),
      tremorHz: num(r.tremor_hz),
      corrections: num(r.corrections),
      pathDeviation: num(r.path_deviation),
    },
    noteCount: num(r.note_count),
    isYou: !!r.is_you,
  }))
}

/** Writes one note against one run. Returns the new note id. */
export async function leaveNote(sessionId: string, note: string): Promise<string> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('supervisor_leave_note', {
    p_session_id: sessionId,
    p_note: note,
  })
  if (error) throw new Error(error.message)
  return String(data ?? '')
}

/** The notes written about MY runs. Read by the trainee, not the supervisor. */
export async function myCoachNotes(limit = 20): Promise<CoachNote[]> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('my_coach_notes', { p_limit: limit })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    noteId: String(r.note_id),
    note: String(r.note ?? ''),
    authorHandle: String(r.author_handle ?? 'Supervisor'),
    exercise: String(r.exercise ?? 'unknown'),
    sessionStarted: new Date(String(r.session_started)).getTime(),
    createdAt: new Date(String(r.created_at)).getTime(),
  }))
}
