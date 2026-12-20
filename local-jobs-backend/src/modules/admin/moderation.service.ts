/**
 * Admin moderation of jobs, reports and reviews. Job decisions are written once here and reused by the
 * review queue and by report resolution, so every path audits, notifies and closes applications alike.
 */
import type { RejectionReason } from '../../domain/rejection-reasons';
import { inTransaction, type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { enqueueNotification } from '../../platform/notify/enqueue';
import { closeOpenApplications } from '../applications/service';
import { onJobPublished } from '../job-alerts/instant';
import * as reviewsRepo from '../reviews/repository';
import * as moderationRepo from './moderation.repository';
import { audit } from './repository';
import type { AdminContext } from './service';
import type { ListJobsQuery, ListReportsQuery, ListReviewsQuery, RejectJobInput, UpdateReportInput } from './schemas';

function withEmployer<T extends { employer_id: string | null; business_name: string | null; employer_city: string | null }>(row: T) {
  const { business_name, employer_city, ...job } = row;
  return { ...job, employer: business_name === null ? null : { user_id: row.employer_id, business_name, city: employer_city } };
}

export async function allJobs({ page, limit, city, status, id }: ListJobsQuery) {
  const { rows, total } = await moderationRepo.listJobs({ city, status, id }, { page, limit });
  return { rows: rows.map(withEmployer), page: { page, limit, total } };
}

export type JobDecision = { kind: 'done'; job: { id: string; title: string; employer_id: string | null } } | { kind: 'not_waiting' } | { kind: 'blocked' };

/**
 * Clears a job from "Jobs to check". A live job (the normal case since post-moderation) only loses its flags, so the
 * employer is not told anything and no alerts go out again. A legacy job still waiting as a draft is published; an
 * employer who is banned, removed or rejected cannot have jobs go live, so that job stays and the caller says why.
 */
export async function approveJobIn(trx: Executor, ctx: AdminContext, jobId: string, extra: Record<string, boolean> = {}): Promise<JobDecision> {
  const before = await moderationRepo.lockJob(jobId, trx);
  if (!before) return { kind: 'not_waiting' };
  const flagged = (before.moderation_reasons?.length ?? 0) > 0;
  if (before.status === 'open' && flagged) {
    const checked = await moderationRepo.markChecked(jobId, ctx.adminId, trx);
    await audit(
      { ...ctx, action: 'approve_job', targetType: 'job', targetId: jobId, details: { from: 'open', to: 'open', checked: true, held_for: before.moderation_reasons ?? [], ...extra } },
      trx,
    );
    return { kind: 'done', job: checked };
  }
  if (before.status !== 'draft') return { kind: 'not_waiting' };
  if (!(await moderationRepo.employerInGoodStanding(before.employer_id, trx))) return { kind: 'blocked' };
  const approved = await moderationRepo.publishJob(jobId, ctx.adminId, trx);
  await audit(
    {
      ...ctx,
      action: 'approve_job',
      targetType: 'job',
      targetId: jobId,
      details: { from: before.status, to: 'open', held_for: before.moderation_reasons ?? [], ...extra },
    },
    trx,
  );
  if (approved.employer_id) {
    await enqueueNotification(trx, { userId: approved.employer_id, template: 'job_approved', params: { jobId, jobTitle: approved.title } });
  }
  await onJobPublished(trx, approved);
  return { kind: 'done', job: approved };
}

interface TakeDown {
  code: RejectionReason;
  note: string | null;
  /** Set when the job came down because of a report. */
  reportId?: string;
  bulk?: boolean;
}

/**
 * Takes a waiting or live job out of the app: `cancelled` with the reason, the employer told, and every
 * worker still waiting on it told their application closed. Null when the job is no longer waiting or live.
 */
export async function takeDownJobIn(trx: Executor, ctx: AdminContext, jobId: string, input: TakeDown) {
  const before = await moderationRepo.lockJob(jobId, trx);
  if (!before || (before.status !== 'draft' && before.status !== 'open')) return null;
  await moderationRepo.cancelJob(jobId, { code: input.code, note: input.note }, trx);
  await audit(
    {
      ...ctx,
      action: 'reject_job',
      targetType: 'job',
      targetId: jobId,
      details: {
        from: before.status,
        to: 'cancelled',
        reason_code: input.code,
        note: input.note,
        ...(input.bulk ? { bulk: true } : {}),
        ...(input.reportId ? { report_id: input.reportId } : {}),
      },
    },
    trx,
  );
  if (before.employer_id) {
    await enqueueNotification(trx, {
      userId: before.employer_id,
      template: 'job_rejected',
      params: { jobId, jobTitle: before.title, reason: input.note, reasonCode: input.code },
    });
  }
  await closeOpenApplications(trx, jobId, before.title, 'job_removed');
  return { id: before.id, title: before.title, employer_id: before.employer_id };
}

const EMPLOYER_BLOCKED = () =>
  new AppError('EMPLOYER_NOT_IN_GOOD_STANDING', 409, "This employer is banned, removed or rejected, so the job can't go live. Restore the employer first, or reject the job.");

export async function approveJob(ctx: AdminContext, jobId: string) {
  const result = await inTransaction(trx => approveJobIn(trx, ctx, jobId));
  if (result.kind === 'blocked') throw EMPLOYER_BLOCKED();
  if (result.kind === 'not_waiting') throw await notWaitingError(jobId);
  return { message: 'Job approved', data: result.job };
}

async function notWaitingError(jobId: string): Promise<AppError> {
  const exists = await inTransaction(trx => moderationRepo.lockJob(jobId, trx));
  return exists ? AppError.conflict('Only a job in "Jobs to check" can be marked as checked') : AppError.notFound('Job not found');
}

/** Allowed from `draft` (held) and `open` (live and found to be a problem). */
export async function rejectJob(ctx: AdminContext, jobId: string, input: RejectJobInput) {
  const taken = await inTransaction(trx => takeDownJobIn(trx, ctx, jobId, { code: input.reason_code, note: input.note ?? null }));
  if (!taken) {
    const exists = await inTransaction(trx => moderationRepo.lockJob(jobId, trx));
    throw exists ? AppError.conflict('Only a job that is waiting for review or live can be rejected') : AppError.notFound('Job not found');
  }
  return { message: 'Job rejected' };
}

export async function reports({ page, limit, status }: ListReportsQuery) {
  const { rows, total } = await moderationRepo.listReports(status, { page, limit });
  const data = rows.map(
    ({
      reporter_phone, reporter_role, reporter_name, reported_phone, reported_role, reported_name,
      reported_job_title, reported_job_city, reported_job_status, ...report
    }) => ({
      ...report,
      reporter: { id: report.reporter_id, name: reporter_name, phone: reporter_phone, role: reporter_role },
      reported_user: report.reported_user_id ? { id: report.reported_user_id, name: reported_name, phone: reported_phone, role: reported_role } : null,
      reported_job: report.reported_job_id ? { id: report.reported_job_id, title: reported_job_title, city: reported_job_city, status: reported_job_status } : null,
    }),
  );
  return { rows: data, page: { page, limit, total } };
}

/** Tells the reporter how their report ended; `acted` only when something was done about it. */
export async function tellReporter(trx: Executor, report: { id: string; reporter_id: string | null }, outcome: 'acted' | 'reviewed') {
  if (!report.reporter_id) return;
  await enqueueNotification(trx, {
    userId: report.reporter_id,
    template: 'report_resolved',
    params: { reportId: report.id, outcome },
    dedupeKey: report.id,
  });
}

const FINAL_REPORT_STATUSES = new Set(['resolved', 'dismissed']);

export async function updateReport(ctx: AdminContext, reportId: string, input: UpdateReportInput) {
  return inTransaction(async trx => {
    const report = await moderationRepo.lockReport(reportId, trx);
    if (!report) throw AppError.notFound('Report not found');
    if (report.status && FINAL_REPORT_STATUSES.has(report.status)) {
      throw AppError.conflict('This report is already closed and cannot be changed');
    }
    let tookDown = false;
    if (input.action === 'take_down_job') {
      if (!report.reported_job_id) throw AppError.validation('This report is not about a job');
      const job = await takeDownJobIn(trx, ctx, report.reported_job_id, { code: input.reason_code ?? 'policy_violation', note: null, reportId });
      if (!job) throw AppError.conflict('This job is not live any more, so there is nothing to take down. Resolve the report without taking it down.');
      tookDown = true;
    }
    await moderationRepo.closeReport(reportId, { status: input.status, notes: input.admin_notes, adminId: ctx.adminId }, trx);
    await audit(
      { ...ctx, action: 'update_report', targetType: 'report', targetId: reportId, details: { from: report.status, to: input.status, action: input.action } },
      trx,
    );
    if (FINAL_REPORT_STATUSES.has(input.status)) await tellReporter(trx, report, tookDown ? 'acted' : 'reviewed');
    return { message: tookDown ? 'Report resolved and job taken down' : 'Report updated' };
  });
}

export async function reviews({ page, limit, hidden }: ListReviewsQuery) {
  const { rows, total } = await reviewsRepo.listForAdmin({ hidden }, { page, limit });
  return { rows, page: { page, limit, total } };
}

/** A repeat of the current state changes nothing and leaves no audit row. */
export async function setReviewVisible(ctx: AdminContext, reviewId: string, visible: boolean, reason: string | null = null) {
  // One transaction with its audit row (m3): a hide that cannot be recorded does not happen.
  const change = await inTransaction(async trx => {
    const result = await reviewsRepo.setVisible(reviewId, visible, trx);
    if (result === 'changed') {
      await audit({ ...ctx, action: visible ? 'show_review' : 'hide_review', targetType: 'review', targetId: reviewId, details: { from_visible: !visible, to_visible: visible, reason } }, trx);
    }
    return result;
  });
  if (change === 'missing') throw AppError.notFound('Review not found');
  return { message: visible ? 'Review visible' : 'Review hidden' };
}
