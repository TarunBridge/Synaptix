// ─────────────────────────────────────────────────────────────
// Admin / review-desk adapter.
//
// THE BOUNDARY IS THE DATABASE, NOT THIS FILE.
//   Everything here is a thin wrapper over migration 0005. Membership of
//   identity.admins is the only thing that grants review rights, that
//   table has no client write policy, and identity.decide_review()
//   re-checks the caller server-side on every call. If someone patched
//   isAdmin() below to return true, they would gain a visible tab and
//   nothing else: every read is RLS-scoped and every write is refused.
//
//   That is the intended design. The client copy of a rule exists to
//   pre-empt the UI, never to enforce it.
// ─────────────────────────────────────────────────────────────

import { getSupabase } from '../supabase'
import type { Role, VerificationStatus } from '../types'

export interface ReviewApplicant {
  userId: string
  legalName: string
  displayName: string
  dateOfBirth: string | null
  role: Role
  userType: 'PATIENT' | 'MEDICAL' | 'ADMIN'
  status: VerificationStatus
  identityVerified: boolean
  institution: string | null
  registryBody: string | null
  category: Role | null
  submittedAt: string | null
  documentCount: number
  triageScore: number | null
  triageBand: 'AUTO_REJECT' | 'NEEDS_INFO' | 'REVIEW' | 'FAST_TRACK' | null
  triageReasons: string[]
}

export interface DeskStats {
  totalUsers: number
  medical: number
  patients: number
  pending: number
  underReview: number
  infoRequired: number
  verified: number
  rejected: number
  decided7d: number
  awaitingLongest: number
  fastTrack: number
  needsReview: number
}

export interface TriageResult {
  processed: number
  autoRejected: number
  needsInfo: number
  flagged: number
}

export interface ReviewEvent {
  at: string
  from: VerificationStatus | null
  to: VerificationStatus
  note: string | null
}

/** Is the signed-in user on the review desk? Server-checked, not guessed. */
export async function isAdmin(): Promise<boolean> {
  try {
    const sb = getSupabase()
    const { data, error } = await sb.rpc('is_admin_check')
    if (!error && typeof data === 'boolean') return data
  } catch {
    /* fall through to the table probe below */
  }
  // Fallback: the admins policy lets a user see their own row (and only
  // their own), so a hit here means the caller is genuinely on the desk.
  try {
    const sb = getSupabase()
    const { data: u } = await sb.auth.getUser()
    if (!u?.user) return false
    const { data, error } = await sb
      .schema('identity').from('admins')
      .select('user_id')
      .eq('user_id', u.user.id)
      .maybeSingle()
    return !error && !!data
  } catch {
    return false
  }
}

/** Everyone with a medical claim, newest submission first. */
export async function reviewQueue(): Promise<ReviewApplicant[]> {
  const sb = getSupabase()
  const { data, error } = await sb
    .schema('identity').from('review_queue')
    .select('*')
  if (error || !data) return []
  return (data as Record<string, unknown>[])
    .map((r) => ({
      userId: String(r.user_id),
      legalName: (r.legal_name as string) ?? '',
      displayName: (r.display_name as string) ?? '',
      dateOfBirth: (r.date_of_birth as string) ?? null,
      role: r.role as Role,
      userType: r.user_type as ReviewApplicant['userType'],
      status: r.verification_status as VerificationStatus,
      identityVerified: !!r.identity_verified,
      institution: (r.institution as string) ?? null,
      registryBody: (r.registry_body as string) ?? null,
      category: (r.category as Role) ?? null,
      submittedAt: (r.submitted_at as string) ?? null,
      documentCount: Number(r.document_count ?? 0),
      triageScore: r.triage_score === null || r.triage_score === undefined
        ? null : Number(r.triage_score),
      triageBand: (r.triage_band as ReviewApplicant['triageBand']) ?? null,
      triageReasons: (r.triage_reasons as string[]) ?? [],
    }))
    .sort((a, b) => {
      // Awaiting a decision floats to the top; the desk should never have
      // to hunt for the work.
      const open = (s: VerificationStatus) =>
        s === 'PENDING' || s === 'UNDER_REVIEW' || s === 'INFO_REQUIRED' ? 0 : 1
      if (open(a.status) !== open(b.status)) return open(a.status) - open(b.status)
      return (b.submittedAt ?? '').localeCompare(a.submittedAt ?? '')
    })
}

export type ReviewOutcome =
  | 'UNDER_REVIEW'
  | 'INFO_REQUIRED'
  | 'REJECTED'
  | 'INSTITUTION_VERIFIED'
  | 'PROFESSIONAL_VERIFIED'

/** Record a decision. The server re-checks that the caller may make it. */
export async function decideReview(
  subject: string,
  outcome: ReviewOutcome,
  note?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sb = getSupabase()
  const { error } = await sb.rpc('decide_review_rpc', {
    subject,
    outcome,
    note: note ?? null,
  })
  if (!error) return { ok: true }
  return { ok: false, error: adminMessage(error.message) }
}

/** The decision history for one applicant. */
export async function reviewHistory(subject: string): Promise<ReviewEvent[]> {
  const sb = getSupabase()
  const { data, error } = await sb
    .schema('identity').from('review_events')
    .select('*')
    .eq('user_id', subject)
    .order('at', { ascending: false })
  if (error || !data) return []
  return (data as Record<string, unknown>[]).map((r) => ({
    at: String(r.at ?? r.created_at ?? ''),
    from: (r.from_status as VerificationStatus) ?? null,
    to: r.to_status as VerificationStatus,
    note: (r.note as string) ?? null,
  }))
}

/** Desk overview counters. */
export async function deskStats(): Promise<DeskStats | null> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('desk_stats_rpc')
  if (error || !data) return null
  const d = data as Record<string, number>
  return {
    totalUsers: d.total_users ?? 0,
    medical: d.medical ?? 0,
    patients: d.patients ?? 0,
    pending: d.pending ?? 0,
    underReview: d.under_review ?? 0,
    infoRequired: d.info_required ?? 0,
    verified: d.verified ?? 0,
    rejected: d.rejected ?? 0,
    decided7d: d.decided_7d ?? 0,
    awaitingLongest: d.awaiting_longest ?? 0,
    fastTrack: d.fast_track ?? 0,
    needsReview: d.needs_review ?? 0,
  }
}

/**
 * Score every open application and act on the clear-cut ones.
 *
 * Auto-rejects and info-requests only. The server refuses to auto-verify,
 * so this can reduce the queue but never grant anyone a professional role.
 */
export async function runTriage(): Promise<
  { ok: true; result: TriageResult } | { ok: false; error: string }
> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('run_triage_rpc')
  if (error) return { ok: false, error: adminMessage(error.message) }
  const d = (data ?? {}) as Record<string, number>
  return {
    ok: true,
    result: {
      processed: d.processed ?? 0,
      autoRejected: d.auto_rejected ?? 0,
      needsInfo: d.needs_info ?? 0,
      flagged: d.flagged ?? 0,
    },
  }
}

/** Apply one non-granting outcome to many applicants at once. */
export async function bulkDecide(
  subjects: string[],
  outcome: 'UNDER_REVIEW' | 'INFO_REQUIRED' | 'REJECTED',
  note?: string,
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('bulk_decide_rpc', {
    subjects, outcome, note: note ?? null,
  })
  if (error) return { ok: false, error: adminMessage(error.message) }
  return { ok: true, count: Number(data ?? 0) }
}

function adminMessage(msg: string): string {
  if (/not a reviewer/i.test(msg)) {
    return 'Your account is not on the review desk.'
  }
  if (/cannot decide their own/i.test(msg)) {
    return 'A reviewer cannot decide their own application. Ask another reviewer.'
  }
  if (/no such applicant/i.test(msg)) return 'That applicant no longer exists.'
  if (/not authenticated/i.test(msg)) return 'Your session expired. Sign in again.'
  if (/one applicant at a time/i.test(msg)) {
    return 'Verification has to be granted one applicant at a time. Bulk actions can only reject or request information.'
  }
  return msg
}
