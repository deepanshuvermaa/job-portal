import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import * as repo from './repository';
import type { CreateReportInput } from './schemas';
import type { Pagination } from '../../platform/http/pagination';

export const REPORTS_PER_DAY = 10;
const DAY_MS = 86_400_000;

/**
 * A repeat of an open report comes back as that report with `already_reported`, so a double tap or a
 * second try is not a second item in the queue. Each user may file {@link REPORTS_PER_DAY} reports a day.
 */
export function createReport(reporterId: string, input: CreateReportInput, now: Date = new Date()) {
  if (input.reported_user_id === reporterId) throw AppError.validation('You cannot report yourself');
  const target = { userId: input.reported_user_id ?? null, jobId: input.reported_job_id ?? null };
  return inTransaction(async trx => {
    await repo.lockReporter(reporterId, trx);
    const existing = await repo.findOpenDuplicate(reporterId, target, trx);
    if (existing) return { report: existing, already_reported: true };
    if ((await repo.countSince(reporterId, new Date(now.getTime() - DAY_MS), trx)) >= REPORTS_PER_DAY) {
      throw new AppError('RATE_LIMITED', 429, `You can send ${REPORTS_PER_DAY} reports a day. Please try again tomorrow.`);
    }
    const report = await repo.insert(
      { reporterId, reportedUserId: target.userId, reportedJobId: target.jobId, reason: input.reason, description: input.description ?? '' },
      trx,
    );
    return { report, already_reported: false };
  });
}

export const myReports = (reporterId: string, page: Pagination) => repo.listByReporter(reporterId, page);
