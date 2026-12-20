import { assessJob } from '../../domain/moderation';
import type { CreateJobInput } from './schemas';

/** The fields whose change sends an approved job back through review. */
export const MODERATED_FIELDS = [
  'title',
  'description',
  'salary_min',
  'salary_max',
  'contact_phone',
  'contact_email',
  'contact_person',
  'required_skills',
] as const;

/** A job's moderated content; fields an edit leaves out or clears are absent or null. */
export type ModeratedJob = { [K in (typeof MODERATED_FIELDS)[number]]?: CreateJobInput[K] | null };

export interface ModerationEmployer {
  userId: string;
  verification_status: string | null;
  auto_approve_jobs: boolean | null;
}

export type ModerationDecision = { decision: 'publish' } | { decision: 'hold'; reasons: string[] };

/** Stable codes stored in `jobs.moderation_reasons`; the console and the employer read them in their own language. */
export const HOLD_REASONS = ['risky_phrase', 'new_employer', 'edited_after_approval'] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];

export interface HoldDetails {
  reasons: HoldReason[];
  /** The scam wording that matched, kept apart from the codes so the admin sees what to look for. */
  phrases: string[];
}

/**
 * The one place a job's content is judged, on create and on every content-changing edit.
 * `hold` sends the job to review (status `draft`) with the risky phrases as reasons. The employer is
 * passed for future rules; the active-job count is the plan limit's concern, not moderation's.
 */
export function moderateJob(job: ModeratedJob, _employer: ModerationEmployer): ModerationDecision {
  const result = assessJob({ title: job.title ?? '', description: job.description ?? '' });
  return result.decision === 'hold' ? { decision: 'hold', reasons: result.reasons.map(r => r.phrase) } : { decision: 'publish' };
}

/** An employer who is not verified with auto-approval waits for an admin even when the wording is clean. */
export const isTrustedEmployer = (employer: ModerationEmployer): boolean =>
  employer.verification_status === 'approved' && employer.auto_approve_jobs === true;

/**
 * Why a job is waiting for an admin, for the review queue and the employer's message. An edit to a job
 * that was already live is marked, because the admin approved the earlier wording, not this one.
 */
export function holdDetails(decision: ModerationDecision, employer: ModerationEmployer, afterApproval = false): HoldDetails {
  const phrases = decision.decision === 'hold' ? decision.reasons : [];
  const reasons: HoldReason[] = [];
  if (afterApproval && phrases.length > 0) reasons.push('edited_after_approval');
  if (phrases.length > 0) reasons.push('risky_phrase');
  if (!afterApproval && !isTrustedEmployer(employer)) reasons.push('new_employer');
  return { reasons, phrases };
}
