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

function adminMessage(msg: string): string {
  if (/not a reviewer/i.test(msg)) {
    return 'Your account is not on the review desk.'
  }
  if (/cannot decide their own/i.test(msg)) {
    return 'A reviewer cannot decide their own application. Ask another reviewer.'
  }
  if (/no such applicant/i.test(msg)) return 'That applicant no longer exists.'
  if (/not authenticated/i.test(msg)) return 'Your session expired. Sign in again.'
  return msg
}
