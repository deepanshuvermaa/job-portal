import type { Updateable } from 'kysely';
import type { Pagination } from '../../platform/http/pagination';
import { LIMITS, type ApplicationClosedReason, type ApplicationStatus } from '../../domain/constants';
import type { AuthUser } from '../../platform/auth/authenticate';
import { inTransaction, type Executor } from '../../platform/db/db';
import type { Applications } from '../../platform/db/database.types';
import { AppError } from '../../platform/http/app-error';
import { enqueueNotification } from '../../platform/notify/enqueue';
import * as interviewsRepo from '../interviews/repository';
import * as jobsRepo from '../jobs/repository';
import { assertOwnedJob } from '../jobs/service';
import * as repo from './repository';
import type { ApplyInput, BulkUpdateInput, UpdateApplicationInput } from './schemas';

export async function apply(workerId: string, jobId: string, input: ApplyInput) {
  const applicationId = await inTransaction(async trx => {
    const id = await repo.applyToJob(
      { jobId, workerId, coverLetter: input.cover_letter ?? null, expectedSalary: input.expected_salary ?? null, dailyLimit: LIMITS.DAILY_APPLICATIONS },
      trx,
    );
    const job = await jobsRepo.findForOwnership(jobId, trx);
    if (job?.employer_id) {
      const workerName = await repo.workerName(workerId, trx);
      await enqueueNotification(trx, {
        userId: job.employer_id,
        template: 'application_received',
        params: { applicationId: id, jobId, jobTitle: job.title, workerName },
        // The id alone would swallow the notice when a withdrawn application is revived by applying again.
        dedupeKey: `${id}:${await repo.appliedAt(id, trx)}`,
      });
    }
    return id;
  });
  return { message: 'Application submitted', application_id: applicationId };
}

/** The newest interview of each application, attached for the timeline (null when there is none). */
async function withInterviews<T extends { id: string }>(rows: T[]) {
  const interviews = await interviewsRepo.latestForApplications(rows.map(row => row.id));
  const byApplication = new Map(interviews.map(({ application_id, ...interview }) => [application_id, interview]));
  return rows.map(row => ({ ...row, interview: byApplication.get(row.id) ?? null }));
}

export async function myApplications(workerId: string, page: Pagination) {
  const { rows: found, total } = await repo.listForWorker(workerId, page);
  const rows = await withInterviews(found);
  const items = rows.map(row => {
    const { job_title, job_city, job_employment_type, job_salary_min, job_salary_max, job_salary_type, job_employer_id, job_status, employer_name, ...application } =
      row;
    return {
      ...application,
      jobs: {
        id: row.job_id,
        title: job_title,
        city: job_city,
        employment_type: job_employment_type,
        salary_min: job_salary_min,
        salary_max: job_salary_max,
        salary_type: job_salary_type,
        employer_id: job_employer_id,
        status: job_status,
        employer_name: employer_name ?? '',
      },
    };
  });
  return { rows: items, total };
}

/** Withdrawing cancels the application's scheduled interviews (no refund: the contact stays unlocked) and tells the employer. */
export async function withdraw(workerId: string, applicationId: string): Promise<void> {
  await inTransaction(async trx => {
    const jobId = await repo.withdraw(applicationId, workerId, trx);
    if (!jobId) {
      if ((await repo.findOwnStatus(applicationId, workerId, trx)) === 'hired') {
        throw new AppError('ALREADY_HIRED', 409, 'You are hired for this job. Talk to the employer if plans changed.');
      }
      throw AppError.notFound('Application not found');
    }
    await interviewsRepo.cancelOpenForApplications([applicationId], trx);
    const job = await jobsRepo.findForOwnership(jobId, trx);
    if (!job?.employer_id) return;
    await enqueueNotification(trx, {
      userId: job.employer_id,
      template: 'application_withdrawn',
      params: { applicationId, jobId, jobTitle: job.title, workerName: await repo.workerName(workerId, trx) },
    });
  });
}

/** `applied` is false for a withdrawn application, so the job page offers "Apply again". */
export async function applicationState(workerId: string, jobId: string) {
  const status = await repo.statusFor(workerId, jobId);
  return { applied: status !== null && status !== 'withdrawn', status };
}

/**
 * Every applicant is visible to the job's owner as soon as they apply; nothing waits for an admin.
 * Contact details are not part of this list; they unlock through an interview or a paid unlock.
 */
export async function applicantsForJob(employerId: string, jobId: string, page: Pagination) {
  await assertOwnedJob(jobId, employerId);
  const { rows: found, total } = await repo.listActiveForJob(jobId, page);
  const rows = await withInterviews(found);
  const items = rows.map(row => {
    const { full_name, city, state, skills, experience_years, photo_url, bio, minimum_salary, joining_days, verification_status, ...application } = row;
    return {
      ...application,
      worker_profiles: {
        full_name: full_name?.trim() ? full_name : 'Candidate',
        city: city ?? '',
        state: state ?? '',
        skills: skills ?? [],
        experience_years: experience_years ?? 0,
        photo_url,
        bio: bio ?? '',
        minimum_salary,
        joining_days,
        verification_status: verification_status ?? 'pending',
      },
    };
  });
  return { rows: items, total };
}

function statusChange(status: ApplicationStatus, notes?: string | null): Updateable<Applications> {
  return { status, status_updated_at: new Date(), employer_notes: notes };
}

interface ChangeTarget {
  id: string;
  worker_id: string | null;
  employer_id: string | null;
  job_id: string | null;
  job_title: string;
  status: string;
}

/**
 * Applies one status change in a transaction. `hired` is the employer's half of the two-sided hire
 * confirmation, never a direct write; `shortlisted` and `rejected` tell the worker through the outbox.
 */
async function applyChange(trx: Executor, target: ChangeTarget, input: { status: ApplicationStatus; notes?: string | null }) {
  if (target.status === 'withdrawn') throw new AppError('APPLICATION_WITHDRAWN', 409, 'The worker withdrew this application');
  if (target.status === 'hired' && input.status !== 'hired') throw AppError.conflict('A hired candidate cannot be moved to another status');
  if (input.status === 'hired') {
    if (!target.employer_id) throw AppError.notFound('Application not found');
    await recordHireConfirmation(trx, target.id, target.employer_id, target.job_title);
    return;
  }
  const settled = await repo.updateUnlessSettled(target.id, statusChange(input.status, input.notes), trx);
  if (settled === 'hired') throw AppError.conflict('A hired candidate cannot be moved to another status');
  if (settled === 'withdrawn') throw new AppError('APPLICATION_WITHDRAWN', 409, 'The worker withdrew this application');
  if (input.status === 'shortlisted' && target.status !== 'shortlisted' && target.worker_id && target.employer_id) {
    await enqueueNotification(trx, {
      userId: target.worker_id,
      template: 'application_shortlisted',
      params: { applicationId: target.id, jobId: target.job_id ?? '', jobTitle: target.job_title, employerName: await repo.employerName(target.employer_id, trx) },
      // Per apply, so a worker who re-applied and is shortlisted again hears about it again.
      dedupeKey: `${target.id}:${await repo.appliedAt(target.id, trx)}`,
    });
  }
  if (input.status === 'rejected' && target.status !== 'rejected' && target.worker_id && target.employer_id) {
    await enqueueNotification(trx, {
      userId: target.worker_id,
      template: 'application_rejected',
      params: {
        applicationId: target.id,
        jobId: target.job_id ?? '',
        jobTitle: target.job_title,
        employerName: await repo.employerName(target.employer_id, trx),
        note: input.notes?.trim() || null,
      },
    });
  }
}

/** Employers may change applications on their own jobs; admins may change any (but cannot hire). */
export async function updateApplication(actor: AuthUser, applicationId: string, input: UpdateApplicationInput): Promise<void> {
  const [application] = await repo.findWithEmployer([applicationId]);
  if (!application) throw AppError.notFound('Application not found');
  if (actor.role !== 'admin' && application.employer_id !== actor.userId) {
    throw AppError.forbidden('This application belongs to another employer');
  }
  if (actor.role === 'admin' && input.status === 'hired') throw AppError.forbidden('Only the employer and the worker can confirm a hire');
  await inTransaction(trx => applyChange(trx, application, { status: input.status, notes: input.employer_notes }));
}

export async function bulkUpdate(employerId: string, input: BulkUpdateInput) {
  const ids = [...new Set(input.applicationIds)];
  const applications = await repo.findWithEmployer(ids);
  if (applications.length !== ids.length) throw AppError.notFound('One or more applications were not found');
  if (applications.some(a => a.employer_id !== employerId)) {
    throw AppError.forbidden('Some applications belong to another employer');
  }
  await inTransaction(async trx => {
    for (const application of applications) await applyChange(trx, application, { status: input.status, notes: input.employer_notes });
  });
  return { message: `${ids.length} applications updated` };
}

/**
 * Either side confirms the hire. The first confirmation asks the other side; the second makes it
 * official (`hired`, vacancy filled). Repeating a confirmation changes and sends nothing.
 */
export async function confirmHire(actor: AuthUser, applicationId: string) {
  const [application] = await repo.findWithEmployer([applicationId]);
  if (!application || (application.worker_id !== actor.userId && application.employer_id !== actor.userId)) {
    throw AppError.notFound('Application not found');
  }
  const result = await inTransaction(trx => recordHireConfirmation(trx, applicationId, actor.userId, application.job_title));
  // Thrown after the commit: the lapse clears the stale confirmation, which a rollback would undo.
  if (result.outcome === 'lapsed') throw new AppError('OFFER_LAPSED', 409, 'This offer is more than 7 days old and has lapsed. Ask the employer to send it again.');
  return result;
}

async function recordHireConfirmation(trx: Executor, applicationId: string, actorId: string, jobTitle: string) {
  const result = await repo.confirmHire(applicationId, actorId, trx);
  if (result.outcome === 'lapsed') {
    await enqueueNotification(trx, {
      userId: result.employer_id,
      template: 'hire_offer_lapsed',
      params: { applicationId, jobId: result.job_id, jobTitle, workerName: await repo.workerName(result.worker_id, trx) },
    });
    return { outcome: result.outcome, job_filled: false };
  }
  if (result.newly_confirmed) {
    const params = { applicationId, jobTitle };
    if (result.outcome === 'hired') {
      await interviewsRepo.completeOpenForApplication(applicationId, trx);
      for (const userId of [result.worker_id, result.employer_id]) {
        await enqueueNotification(trx, { userId, template: 'hired', params, dedupeKey: applicationId });
      }
      if (result.job_filled) await closeOpenApplications(trx, result.job_id, jobTitle, 'job_filled');
    } else {
      const userId = actorId === result.employer_id ? result.worker_id : result.employer_id;
      await enqueueNotification(trx, { userId, template: 'hire_confirm_request', params, dedupeKey: applicationId });
    }
  }
  return { outcome: result.outcome, job_filled: result.job_filled };
}

/**
 * Closes the job's waiting applications in the caller's transaction, cancels their open interviews and
 * tells each worker why: the one path for a job that filled, was taken down, or lost its employer (A21).
 */
export async function closeOpenApplications(trx: Executor, jobId: string, jobTitle: string, reason: ApplicationClosedReason): Promise<number> {
  const closed = await repo.closeOpenForJob(jobId, reason, trx);
  await interviewsRepo.cancelOpenForApplications(closed.map(a => a.id), trx);
  for (const application of closed) {
    if (!application.worker_id) continue;
    await enqueueNotification(trx, {
      userId: application.worker_id,
      template: 'application_closed',
      params: { applicationId: application.id, jobTitle, reason },
      dedupeKey: `${application.id}:closed`,
    });
  }
  return closed.length;
}
