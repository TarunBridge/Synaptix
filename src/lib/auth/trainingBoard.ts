// ─────────────────────────────────────────────────────────────
// Training domain, server side.
//
// Until v2.12.0 the leaderboard was a hard-coded COHORT array merged with
// the local score, and no session had ever left the phone - a reinstall
// erased every run. These five calls are the whole of the real thing.
//
// Everything goes through SECURITY DEFINER functions rather than table
// access, for one reason: ranking requires reading rows belonging to other
// people, which RLS correctly forbids. The functions return a handle and a
// score and nothing else - never a user_id - so the training domain stays
// unjoinable to identity or health from the client, which is why it has
// its own schema in the first place.
// ─────────────────────────────────────────────────────────────

import { getSupabase } from '../supabase'

export interface BoardRow {
  rank: number
  handle: string
  edgeScore: number
  isYou: boolean
}

export interface Standing {
  handle: string
  edgeScore: number
  cohort: string | null
  globalRank: number
  cohortRank: number
  sessions: number
}

export type BoardScope = 'GLOBAL' | 'COHORT'

/**
 * Creates the training identity if this account has none.
 *
 * Called when a run completes rather than at signup: most accounts never
 * train, and a board padded with zeroes tells a new user their cohort is
 * dead. The cohort is passed when known - it comes from the professional
 * record, which is filled during verification, so it often arrives after
 * the first session and fills a blank then.
 */
export async function ensureTrainingIdentity(cohort?: string | null) {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('ensure_training_identity', { p_cohort: cohort ?? null })
  if (error) throw new Error(error.message)
  const row = Array.isArray(data) ? data[0] : data
  return row as { training_id: string; handle: string; edge_score: number; cohort: string | null } | null
}

/**
 * Posts a completed run and returns the Edge Score the SERVER computed.
 *
 * The client sends what it did; the database decides what that is worth,
 * as the rolling mean of the last ten runs clamped to 0..1000. The screen
 * then shows the returned number rather than its own arithmetic, so the
 * figure on the board and the figure in Scores can never disagree.
 */
export async function submitSession(startedAt: number, payload: Record<string, unknown>) {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('submit_training_session', {
    p_started_at: new Date(startedAt).toISOString(),
    p_payload: payload,
  })
  if (error) throw new Error(error.message)
  return typeof data === 'number' ? data : 0
}

export async function fetchBoard(scope: BoardScope, limit = 50): Promise<BoardRow[]> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('leaderboard_rpc', { p_scope: scope, p_limit: limit })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    rank: Number(r.rank),
    handle: String(r.handle),
    edgeScore: Number(r.edge_score),
    isYou: !!r.is_you,
  }))
}

export async function fetchStanding(): Promise<Standing | null> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('my_training_standing')
  if (error) throw new Error(error.message)
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined
  if (!r) return null
  return {
    handle: String(r.handle),
    edgeScore: Number(r.edge_score),
    cohort: (r.cohort as string | null) ?? null,
    globalRank: Number(r.global_rank),
    cohortRank: Number(r.cohort_rank),
    sessions: Number(r.sessions),
  }
}

/**
 * Renames the trainee on the board.
 *
 * The uniqueness and shape rules live in the database as well as in
 * validateHandle(), because a client-side rule is a suggestion. The
 * function raises sentences rather than SQLSTATEs so the sheet can show
 * the reason directly.
 */
export async function setHandleRemote(handle: string): Promise<string> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('set_training_handle', { p_handle: handle })
  if (error) throw new Error(error.message)
  return String(data ?? handle)
}
