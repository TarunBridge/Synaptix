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
  saIdLastFour: string | null
  saIdVerified: boolean
  role: Role
  userType: 'PATIENT' | 'MEDICAL' | 'ADMIN'
  status: VerificationStatus
  identityVerified: boolean
  institution: string | null
  registryBody: string | null
  category: Role | null
  registrationNumber: string | null
  submittedAt: string | null
  documentCount: number
  /** How many other accounts submitted a byte-identical document. 0 when clean. */
  sharedDocuments: number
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
  // Throw rather than return [], so the desk can distinguish "no
  // applications" from "the read was refused". Returning an empty array on
  // error is how a missing grant on identity.triage managed to look like an
  // empty queue for weeks.
  if (error) throw new Error(error.message)
  if (!data) return []
  return (data as Record<string, unknown>[])
    .map((r) => ({
      userId: String(r.user_id),
      legalName: (r.legal_name as string) ?? '',
      displayName: (r.display_name as string) ?? '',
      dateOfBirth: (r.date_of_birth as string) ?? null,
      saIdLastFour: (r.sa_id_last_four as string) ?? null,
      saIdVerified: !!r.sa_id_verified,
      role: r.role as Role,
      userType: r.user_type as ReviewApplicant['userType'],
      status: r.verification_status as VerificationStatus,
      identityVerified: !!r.identity_verified,
      institution: (r.institution as string) ?? null,
      registryBody: (r.registry_body as string) ?? null,
      category: (r.category as Role) ?? null,
      registrationNumber: (r.registration_number as string) ?? null,
      submittedAt: (r.submitted_at as string) ?? null,
      documentCount: Number(r.document_count ?? 0),
      sharedDocuments: Number(r.shared_documents ?? 0),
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

export interface CredentialDoc {
  documentId: string
  kind: string
  filename: string
  mime: string
  sizeBytes: number
  uploadedAt: string
}

/** Documents attached to one application. Reviewer-only. */
export async function applicantDocuments(subject: string): Promise<CredentialDoc[]> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('applicant_documents_rpc', { subject })
  if (error || !data) return []
  return data as CredentialDoc[]
}

/**
 * Open a credential document.
 *
 * Two server round-trips on purpose. The RPC checks desk membership and
 * writes a CREDENTIAL_VIEWED audit row before handing back the path; only
 * then is a short-lived signed URL minted. Viewing someone's ID leaves a
 * trace naming the reviewer who did it.
 */
export async function openCredential(
  documentId: string,
): Promise<{ ok: true; url: string; filename: string } | { ok: false; error: string }> {
  const sb = getSupabase()
  const { data, error } = await sb.rpc('open_credential_rpc', { document: documentId })
  if (error || !data) {
    return { ok: false, error: adminMessage(error?.message ?? 'Could not open that document.') }
  }
  const d = data as { path: string; filename: string }
  const { data: signed, error: sErr } = await sb.storage
    .from('credentials')
    .createSignedUrl(d.path, 120)   // two minutes is ample to view or save
  if (sErr || !signed?.signedUrl) {
    return { ok: false, error: 'The document could not be retrieved from storage.' }
  }
  return { ok: true, url: signed.signedUrl, filename: d.filename }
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
