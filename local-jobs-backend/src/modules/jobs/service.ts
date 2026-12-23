/**
 * Employer-side job management. Ownership is enforced here so every entry point gets it.
 */
import { LIMITS, type JobStatus } from '../../domain/constants';
import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
// applications/service imports assertOwnedJob from here; both sides only call each other inside functions.
import { closeOpenApplications } from '../applications/service';
import * as employersRepo from '../employers/repository';
import { onJobPublished } from '../job-alerts/instant';
import { holdDetails, MODERATED_FIELDS, moderateJob, type ModeratedJob } from './moderation';
import * as repo from './repository';
import { jobRangeIssues, type CreateJobInput, type UpdateJobInput } from './schemas';
import type { Pagination } from '../../platform/http/pagination';

/** A rejected employer's jobs are hidden from every feed, so letting them post or reopen one is a dead end with no hint. */
const notInGoodStanding = () => new AppError(
  'EMPLOYER_NOT_IN_GOOD_STANDING',
  403,
  "Your business profile was rejected, so you can't post or reopen jobs. Fix your profile and send it for review again.",
);

/** An admin pause is not the employer's to fix, so it must not read like the rejected-profile message. */
const postingSuspended = () => new AppError(
  'POSTING_SUSPENDED',
  403,
  'Posting jobs is paused on your account. Please contact support to find out why and to start posting again.',
);

export async function assertGoodStanding(employerId: string): Promise<void> {
  if (await repo.employerStanding(employerId)) return;
  throw (await repo.postingSuspended(employerId)) ? postingSuspended() : notInGoodStanding();
}

export async function assertOwnedJob(jobId: string, employerId: string) {
  const job = await repo.findForOwnership(jobId);
  if (!job) throw AppError.notFound('Job not found');
  if (job.employer_id !== employerId) throw AppError.forbidden('This job belongs to another employer');
  return job;
}

/**
 * Every job goes live at once (post-moderation, CONTRACTS A29). Moderation still runs: a job with reasons (risky
 * wording, a new employer) is live and also listed in the admin's "Jobs to check", where it can be taken down.
 * The active-job limit is checked in the insert's transaction (PLAN_LIMIT).
 */
/** `afterWrite` runs in the insert's transaction, after the publish hooks (an admin posting for an employer audits there). */
export async function createJob(employerId: string, input: CreateJobInput, afterWrite?: repo.AfterWrite) {
  await assertGoodStanding(employerId);
  const employer = await employersRepo.findModeration(employerId);
  if (!employer) throw AppError.notFound('Please complete your business profile first');
  const judged = { userId: employerId, ...employer };
  const hold = holdDetails(moderateJob(input, judged), judged);
  return repo.insert(
    {
      ...input,
      location: input.location ?? input.city,
      employer_id: employerId,
      status: 'open',
      approved_at: new Date(),
      // #5: the same lifetime a template post gets; the daily expire-jobs task closes the job after it.
      expiry_date: new Date(Date.now() + LIMITS.JOB_DEFAULT_LIFETIME_DAYS * 86_400_000),
      moderation_reasons: hold.reasons,
      moderation_phrases: hold.phrases,
    },
    async (trx, job) => {
      await onJobPublished(trx, job);
      await afterWrite?.(trx, job);
    },
  );
}

export const listMyJobs = (employerId: string, page: Pagination) => repo.listByEmployer(employerId, page);

/** 404 when missing, 403 when another employer's, like every other owner route. */
export async function getMyJob(employerId: string, jobId: string) {
  await assertOwnedJob(jobId, employerId);
  const job = await repo.findOwned(jobId, employerId);
  if (!job) throw AppError.notFound('Job not found');
  return job;
}

/** A live or waiting job can be fixed; a filled, closed or cancelled one is history (post a new job instead). */
const EDITABLE_STATUSES: ReadonlySet<string> = new Set(['draft', 'open']);

/** The patch must leave a consistent job: `{ salary_min: 99999 }` is judged against the stored maximum. */
async function assertMergedRanges(jobId: string, input: UpdateJobInput): Promise<void> {
  const current = await repo.findRanges(jobId);
  const merged = { ...current, ...definedOnly(input) };
  const issues = jobRangeIssues(merged);
  if (issues.length > 0) throw AppError.validation(issues[0]!.message, issues);
}

export async function updateJob(employerId: string, jobId: string, input: UpdateJobInput): Promise<{ status: JobStatus; moderation_reasons: string[] }> {
  const job = await assertOwnedJob(jobId, employerId);
  if (!EDITABLE_STATUSES.has(job.status)) throw AppError.conflict(`This job is ${job.status} and can't be edited. Post a new job instead.`);
  await assertMergedRanges(jobId, input);
  // jobs.location is NOT NULL: clearing it falls back to the city.
  const location = input.location === null ? (input.city ?? job.city) : input.location;
  const reviewed = await reviewEdit(employerId, jobId, job.status, input);
  await repo.update(jobId, { ...input, location, ...reviewed });
  const after = await repo.findModerationState(jobId);
  return { status: (after?.status ?? job.status) as JobStatus, moderation_reasons: after?.moderation_reasons ?? [] };
}

/**
 * An edit to a job's content is judged again, and the job stays live. Its reasons follow the new wording, so the
 * admin's list never shows a phrase the employer has since removed; a risky edit to a job nobody flagged adds it
 * to "Jobs to check", marked as an edit.
 */
async function reviewEdit(employerId: string, jobId: string, status: string, input: UpdateJobInput) {
  if (!EDITABLE_STATUSES.has(status) || !MODERATED_FIELDS.some(field => input[field] !== undefined)) return {};
  const [current, employer, state] = await Promise.all([repo.findContent(jobId), employersRepo.findModeration(employerId), repo.findModerationState(jobId)]);
  if (!current || !employer) return {};
  const merged: ModeratedJob = { ...current, ...definedOnly(input) };
  const judged = { userId: employerId, ...employer };
  const decision = moderateJob(merged, judged);
  const flagged = (state?.moderation_reasons?.length ?? 0) > 0;
  if (!flagged && decision.decision !== 'hold') return {};
  const afterApproval = !flagged || (state?.moderation_reasons?.includes('edited_after_approval') ?? false);
  const hold = holdDetails(decision, judged, afterApproval);
  return { moderation_reasons: hold.reasons, moderation_phrases: hold.phrases };
}

const definedOnly = (input: UpdateJobInput) => Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));

const CLOSE_TRANSITIONS: Partial<Record<string, JobStatus>> = { open: 'closed', filled: 'closed', draft: 'cancelled' };

/**
 * Closing an unapproved draft cancels it, so a later reopen cannot skip moderation. Closing an open job also
 * closes its waiting applications and tells each worker, in the same transaction, so nobody waits on a job
 * that no longer hires (QW-03).
 */
export async function closeJob(employerId: string, jobId: string): Promise<void> {
  const job = await assertOwnedJob(jobId, employerId);
  const next = CLOSE_TRANSITIONS[job.status];
  if (!next) return;
  await inTransaction(async trx => {
    await repo.update(jobId, { status: next }, trx);
    if (job.status === 'open') await closeOpenApplications(trx, jobId, job.title, 'job_closed');
  });
}

export async function reopenJob(employerId: string, jobId: string): Promise<void> {
  const job = await assertOwnedJob(jobId, employerId);
  if (job.status !== 'closed') throw AppError.conflict('Only a closed job can be reopened');
  await assertGoodStanding(employerId);
  await repo.reopen(jobId, employerId, onJobPublished);
}

export async function extendJob(employerId: string, jobId: string, days: number): Promise<void> {
  await assertOwnedJob(jobId, employerId);
  const now = new Date();
  await repo.update(jobId, { expiry_date: new Date(now.getTime() + days * 86_400_000), last_extended_at: now });
}

export async function jobAnalytics(employerId: string, jobId: string) {
  await assertOwnedJob(jobId, employerId);
  const [job, counts, totalViews] = await Promise.all([
    repo.findPublic(jobId),
    repo.applicationCountsByStatus(jobId),
    repo.countViews(jobId),
  ]);
  const countOf = (status: string) => counts.find(c => c.status === status)?.count ?? 0;
  return {
    job,
    applicationStats: {
      pending: countOf('pending'),
      shortlisted: countOf('shortlisted'),
      rejected: countOf('rejected'),
      hired: countOf('hired'),
      withdrawn: countOf('withdrawn'),
    },
    totalApplications: counts.reduce((sum, c) => sum + c.count, 0),
    totalViews,
  };
}
