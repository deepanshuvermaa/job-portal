import { randomUUID } from 'crypto';
import type { AuthUser } from '../../platform/auth/authenticate';
import { inTransaction, type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import * as applicationsRepo from '../applications/repository';
import { enqueueNotification } from '../../platform/notify/enqueue';
import * as unlocksRepo from '../unlocks/repository';
import * as repo from './repository';
import type { InterviewStatusInput, RespondInput, ScheduleInterviewInput } from './schemas';

const ADMIN_LIST_LIMIT = 200;
const PARTY_LIST_LIMIT = 500;

/**
 * Books the interview and unlocks the worker's contact in one transaction (CONTRACTS A20, A21).
 * The interview shares the contact, so the credit buys the contact for good: one credit per worker,
 * a second booking or a later unlock is free, and cancelling refunds nothing because the number was
 * already shared. A no-show still earns the credit back, once per worker (report_no_show).
 */
export async function schedule(employerId: string, input: ScheduleInterviewInput) {
  const [application] = await applicationsRepo.findWithEmployer([input.application_id]);
  if (!application) throw AppError.notFound('Application not found');
  if (application.employer_id !== employerId) throw AppError.forbidden('This application belongs to another employer');
  if (!application.worker_id) throw AppError.notFound('Application not found');
  const workerId = application.worker_id;
  // A withdrawn application is the worker taking their consent back; a rejected or closed one is over. Neither may share a phone.
  if (application.status === 'withdrawn') throw new AppError('APPLICATION_WITHDRAWN', 409, 'The worker withdrew this application');
  if (application.status !== 'pending' && application.status !== 'shortlisted') {
    throw new AppError('NOT_HIREABLE', 409, 'This application is closed, so an interview cannot be booked');
  }

  return inTransaction(async trx => {
    const id = randomUUID();
    await repo.unlockContactFor(employerId, workerId, application.id, trx);
    const interview = await repo.insert(
      {
        id,
        application_id: application.id,
        worker_id: workerId,
        employer_id: employerId,
        job_id: application.job_id,
        interview_type: input.interview_type,
        scheduled_at: input.scheduled_at,
        duration_minutes: input.duration_minutes,
        location: input.location ?? null,
        notes: input.notes ?? null,
        status: 'scheduled',
      },
      trx,
    );
    await applicationsRepo.shortlistIfPending(application.id, trx);
    const parties = await repo.findParties(id, trx);
    await enqueueNotification(trx, {
      userId: workerId,
      template: 'interview_scheduled',
      params: {
        interviewId: id,
        jobTitle: application.job_title,
        employerName: parties?.employer_name ?? 'Employer',
        scheduledAt: input.scheduled_at.toISOString(),
        location: input.location ?? null,
      },
      dedupeKey: id,
    });
    return interview;
  });
}

export async function myInterviews(user: AuthUser) {
  const rows =
    user.role === 'admin'
      ? await repo.listFor({}, ADMIN_LIST_LIMIT)
      : await repo.listFor(user.role === 'worker' ? { workerId: user.userId } : { employerId: user.userId }, PARTY_LIST_LIMIT);
  return rows.map(({ job_title, job_city, worker_name, worker_city, worker_photo_url, employer_name, employer_city, ...interview }) => ({
    ...interview,
    job: job_title === null ? null : { id: interview.job_id, title: job_title, city: job_city },
    worker: worker_name === null ? null : { full_name: worker_name, city: worker_city, photo_url: worker_photo_url },
    employer: employer_name === null ? null : { business_name: employer_name, city: employer_city },
  }));
}

/**
 * Completing is a plain status change; cancelling goes through cancel_interview(). Since A21 the booking credit
 * bought the contact, so cancelling refunds only an interview paid the old way (interview_spend).
 */
export async function updateStatus(employerId: string, interviewId: string, input: InterviewStatusInput): Promise<void> {
  if (input.status === 'cancelled') {
    await inTransaction(async trx => {
      const outcome = await repo.cancel(interviewId, employerId, trx);
      await notifyCancelled(trx, interviewId, outcome.worker_id);
    });
    return;
  }
  if (!(await repo.markCompleted(interviewId, employerId))) throw AppError.notFound('Interview not found');
}

async function notifyCancelled(trx: Executor, interviewId: string, workerId: string): Promise<void> {
  const parties = await repo.findParties(interviewId, trx);
  await enqueueNotification(trx, {
    userId: workerId,
    template: 'interview_cancelled',
    params: { interviewId, jobTitle: parties?.job_title ?? '', employerName: parties?.employer_name ?? 'Employer' },
    dedupeKey: interviewId,
  });
}

/** The employer reports that the worker did not come. The no-show is always recorded inside the window; the credit comes back once per worker and within the monthly cap, and refund_skipped says why it did not. */
export async function reportNoShow(employerId: string, interviewId: string) {
  const { refunded, refund_skipped } = await inTransaction(trx => repo.markNoShow(interviewId, employerId, trx));
  return { refunded, refund_skipped: refund_skipped ?? null };
}

/** The worker accepts, declines or asks to reschedule; the employer hears about it through the outbox. */
export async function respond(workerId: string, interviewId: string, input: RespondInput): Promise<void> {
  await inTransaction(async trx => {
    const updated = await repo.recordResponse(interviewId, workerId, input.response, input.note ?? null, trx);
    if (!updated) throw await missingOrClosed(workerId, interviewId);
    const parties = await repo.findParties(interviewId, trx);
    await enqueueNotification(trx, {
      userId: updated.employer_id,
      template: 'interview_response',
      params: { interviewId, jobTitle: parties?.job_title ?? '', workerName: parties?.worker_name ?? 'Candidate', response: input.response },
    });
  });
}

async function missingOrClosed(workerId: string, interviewId: string): Promise<AppError> {
  const parties = await repo.findParties(interviewId);
  if (!parties || parties.worker_id !== workerId) return AppError.notFound('Interview not found');
  return new AppError('INTERVIEW_CLOSED', 409, 'This interview can no longer be answered');
}

/** Only the two parties and admins may see an interview; phones are shared while it is live or done. */
export async function interviewDetail(user: AuthUser, interviewId: string) {
  const row = await repo.findDetail(interviewId);
  if (!row) throw AppError.notFound('Interview not found');
  if (user.role !== 'admin' && row.worker_id !== user.userId && row.employer_id !== user.userId) {
    throw AppError.forbidden('You are not part of this interview');
  }
  // An admin who took the contact away from the employer takes it from the interview screen too.
  const revoked = user.userId === row.employer_id && (await unlocksRepo.isRevoked(row.employer_id, row.worker_id));
  const contactShared = row.status === 'scheduled' || row.status === 'completed';
  const { job_title, job_city, job_employment_type, worker_name, worker_city, worker_state, worker_photo_url, worker_skills,
    employer_name, employer_city, employer_state, worker_phone, employer_phone, ...interview } = row;
  return {
    ...interview,
    job: job_title === null ? null : { id: interview.job_id, title: job_title, city: job_city, employment_type: job_employment_type },
    worker: {
      user_id: interview.worker_id,
      full_name: worker_name,
      city: worker_city,
      state: worker_state,
      photo_url: worker_photo_url,
      skills: worker_skills,
      contact: contactShared && !revoked ? { phone: worker_phone } : null,
    },
    employer: {
      user_id: interview.employer_id,
      business_name: employer_name,
      city: employer_city,
      state: employer_state,
      contact: contactShared ? { phone: employer_phone } : null,
    },
  };
}
