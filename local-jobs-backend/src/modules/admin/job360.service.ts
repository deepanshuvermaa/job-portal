/**
 * The admin Job 360 page and its actions (CONTRACTS A29). Every action locks what it changes, writes one audit row
 * against the job (so the job's history shows everything done through it) and tells the person it affects.
 * A repeat that changes nothing leaves no audit row and sends nothing.
 */
import { inTransaction, type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { enqueueNotification } from '../../platform/notify/enqueue';
import { closeOpenApplications } from '../applications/service';
import * as interviewsRepo from '../interviews/repository';
import { onJobPublished } from '../job-alerts/instant';
import * as repo from './job360.repository';
import type { EditJobInput, ExcludeMatchInput, NoteInput, ReasonedInput } from './job360.schemas';
import { EDITABLE_FIELDS } from './job360.schemas';
import { audit } from './repository';
import type { AdminContext } from './service';
import { sql } from 'kysely';

export async function job360(jobId: string) {
  const job = await repo.findJob360(jobId);
  if (!job) throw AppError.notFound('Job not found');
  const [history, applications, interviews, invites, suggested, hidden, reports] = await Promise.all([
    repo.historyOf(jobId),
    repo.applicationsOf(jobId),
    repo.interviewsOf(jobId),
    repo.invitesOf(jobId),
    job.status === 'open' ? repo.suggestedOf(jobId) : Promise.resolve([]),
    repo.exclusionsOf(jobId),
    repo.reportsAboutJob(jobId),
  ]);
  return { job, history, applications, interviews, invites, matches: { suggested, hidden }, reports };
}

const notFound = () => AppError.notFound('Job not found');
const wrongState = (message: string) => AppError.conflict(message);

async function lockedJob(trx: Executor, jobId: string) {
  const job = await repo.lockJobFacts(jobId, trx);
  if (!job) throw notFound();
  return job;
}

async function tellEmployer(
  trx: Executor,
  job: { id: string; employer_id: string | null; title: string },
  action: 'closed' | 'reopened' | 'filled' | 'restored' | 'edited',
  why: { code?: string | null; note?: string | null },
) {
  if (!job.employer_id) return;
  await enqueueNotification(trx, {
    userId: job.employer_id,
    template: 'job_admin_update',
    params: { jobId: job.id, jobTitle: job.title, action, reason: why.note ?? null, reasonCode: why.code ?? null },
  });
}

/** Puts back the applications that closed only because the job went away (taken down or closed), not ones an admin closed one by one. */
async function reviveApplications(trx: Executor, jobId: string): Promise<number> {
  const rows = await trx
    .updateTable('applications')
    .set({ status: 'pending', closed_reason: null, status_updated_at: sql`now()`, updated_at: sql`now()` })
    .where('job_id', '=', jobId)
    .where('status', '=', 'rejected')
    .where('closed_reason', 'in', ['job_removed', 'job_closed'])
    .returning('id')
    .execute();
  return rows.length;
}

export async function closeJob(ctx: AdminContext, jobId: string, input: ReasonedInput) {
  await inTransaction(async trx => {
    const job = await lockedJob(trx, jobId);
    if (job.status !== 'open') throw wrongState('Only a live job can be closed');
    await trx.updateTable('jobs').set({ status: 'closed' }).where('id', '=', jobId).execute();
    const closed = await closeOpenApplications(trx, jobId, job.title, 'job_removed');
    await audit({ ...ctx, action: 'close_job', targetType: 'job', targetId: jobId, details: { from: 'open', to: 'closed', reason_code: input.reason_code, note: input.note ?? null, applications_closed: closed } }, trx);
    await tellEmployer(trx, job, 'closed', { code: input.reason_code, note: input.note });
  });
  return { message: 'Job closed' };
}

export async function fillJob(ctx: AdminContext, jobId: string, input: NoteInput) {
  await inTransaction(async trx => {
    const job = await lockedJob(trx, jobId);
    if (job.status !== 'open') throw wrongState('Only a live job can be marked as filled');
    await trx.updateTable('jobs').set({ status: 'filled' }).where('id', '=', jobId).execute();
    const closed = await closeOpenApplications(trx, jobId, job.title, 'job_filled');
    await audit({ ...ctx, action: 'fill_job', targetType: 'job', targetId: jobId, details: { from: 'open', to: 'filled', note: input.note ?? null, applications_closed: closed } }, trx);
    await tellEmployer(trx, job, 'filled', { note: input.note });
  });
  return { message: 'Job marked as filled' };
}

/** Reopening a closed job and restoring a taken-down one both put it live; an admin override does not take a plan slot. */
async function putLive(ctx: AdminContext, jobId: string, from: 'closed' | 'cancelled', input: NoteInput) {
  await inTransaction(async trx => {
    const job = await lockedJob(trx, jobId);
    if (job.status !== from) {
      throw wrongState(from === 'closed' ? 'Only a closed job can be reopened' : 'Only a job that was taken down can be restored');
    }
    if (!(await repo.employerInGoodStanding(job.employer_id, trx))) {
      throw new AppError('EMPLOYER_NOT_IN_GOOD_STANDING', 409, "This employer is banned, removed or rejected, so the job can't go live. Restore the employer first.");
    }
    const taken = from === 'cancelled'
      ? await trx.selectFrom('jobs').select('rejected_at').where('id', '=', jobId).executeTakeFirstOrThrow()
      : null;
    if (from === 'cancelled' && !taken?.rejected_at) throw wrongState('The employer cancelled this job themselves, so it cannot be restored here');
    await trx
      .updateTable('jobs')
      .set({ status: 'open', approved_at: new Date(), approved_by: ctx.adminId, moderation_reasons: [], moderation_phrases: [], rejection_reason: null, rejection_note: null, rejected_at: null })
      .where('id', '=', jobId)
      .execute();
    const revived = await reviveApplications(trx, jobId);
    await audit({ ...ctx, action: from === 'closed' ? 'reopen_job' : 'restore_job', targetType: 'job', targetId: jobId, details: { from, to: 'open', note: input.note ?? null, applications_restored: revived } }, trx);
    await tellEmployer(trx, job, from === 'closed' ? 'reopened' : 'restored', { note: input.note });
    await onJobPublished(trx, { id: jobId });
  });
  return { message: from === 'closed' ? 'Job reopened' : 'Job restored' };
}

export const reopenJob = (ctx: AdminContext, jobId: string, input: NoteInput) => putLive(ctx, jobId, 'closed', input);
export const restoreJob = (ctx: AdminContext, jobId: string, input: NoteInput) => putLive(ctx, jobId, 'cancelled', input);

/** Corrects wording, pay or contact fields. The audit row keeps each changed field's before and after. */
export async function editJob(ctx: AdminContext, jobId: string, input: EditJobInput) {
  const changed = await inTransaction(async trx => {
    const job = await lockedJob(trx, jobId);
    const changes: Record<string, { from: string | number | null; to: string | number | null }> = {};
    const values: Record<string, string | number | null> = {};
    for (const field of EDITABLE_FIELDS) {
      const next = input[field];
      if (next === undefined) continue;
      const before = job[field] ?? null;
      if (String(before ?? '') === String(next ?? '')) continue;
      if ((field === 'title' || field === 'description') && next === null) continue;
      changes[field] = { from: before, to: next };
      values[field] = next;
    }
    if (Object.keys(changes).length === 0) return false;
    const min = (values.salary_min ?? job.salary_min) as number | null;
    const max = (values.salary_max ?? job.salary_max) as number | null;
    if (min != null && max != null && Number(min) > Number(max)) throw AppError.validation('Minimum salary cannot be more than maximum salary');
    await trx.updateTable('jobs').set(values).where('id', '=', jobId).execute();
    await audit({ ...ctx, action: 'edit_job', targetType: 'job', targetId: jobId, details: { reason: input.reason, changes } }, trx);
    await tellEmployer(trx, job, 'edited', { note: input.reason });
    return true;
  });
  return { message: changed ? 'Job updated' : 'Nothing changed', changed };
}

export async function closeApplication(ctx: AdminContext, applicationId: string, input: ReasonedInput) {
  await inTransaction(async trx => {
    const app = await trx
      .selectFrom('applications as a')
      .innerJoin('jobs as j', 'j.id', 'a.job_id')
      .select(['a.id', 'a.worker_id', 'a.job_id', 'a.status', 'j.title'])
      .where('a.id', '=', applicationId)
      .forUpdate('a')
      .executeTakeFirst();
    if (!app || !app.job_id) throw AppError.notFound('Application not found');
    if (app.status !== 'pending' && app.status !== 'shortlisted') throw wrongState('Only an application that is still waiting can be closed');
    await trx
      .updateTable('applications')
      .set({ status: 'rejected', closed_reason: 'admin_removed', status_updated_at: sql`now()`, updated_at: sql`now()` })
      .where('id', '=', applicationId)
      .execute();
    await interviewsRepo.cancelOpenForApplications([applicationId], trx);
    await audit({ ...ctx, action: 'close_application', targetType: 'job', targetId: app.job_id, details: { application_id: applicationId, worker_id: app.worker_id, from: app.status, to: 'rejected', reason_code: input.reason_code, note: input.note ?? null } }, trx);
    if (app.worker_id) {
      await enqueueNotification(trx, { userId: app.worker_id, template: 'application_closed', params: { applicationId, jobTitle: app.title, reason: 'admin_removed' } });
    }
  });
  return { message: 'Application closed' };
}

export async function reopenApplication(ctx: AdminContext, applicationId: string, input: NoteInput) {
  await inTransaction(async trx => {
    const app = await trx
      .selectFrom('applications as a')
      .innerJoin('jobs as j', 'j.id', 'a.job_id')
      .select(['a.id', 'a.worker_id', 'a.job_id', 'a.status', 'a.closed_reason', 'j.title', 'j.status as job_status'])
      .where('a.id', '=', applicationId)
      .forUpdate('a')
      .executeTakeFirst();
    if (!app || !app.job_id) throw AppError.notFound('Application not found');
    if (app.status !== 'rejected' || app.closed_reason === null) throw wrongState('Only an application that was closed can be reopened');
    if (app.job_status !== 'open') throw wrongState('The job is not live, so the application cannot be reopened. Reopen the job first.');
    await trx
      .updateTable('applications')
      .set({ status: 'pending', closed_reason: null, status_updated_at: sql`now()`, updated_at: sql`now()` })
      .where('id', '=', applicationId)
      .execute();
    await audit({ ...ctx, action: 'reopen_application', targetType: 'job', targetId: app.job_id, details: { application_id: applicationId, worker_id: app.worker_id, from: 'rejected', to: 'pending', closed_reason: app.closed_reason, note: input.note ?? null } }, trx);
    if (app.worker_id) {
      await enqueueNotification(trx, { userId: app.worker_id, template: 'application_reopened', params: { applicationId, jobTitle: app.title } });
    }
  });
  return { message: 'Application reopened' };
}

/** Cancels a scheduled interview without a refund (the contact it unlocked stays unlocked) and tells both sides. */
export async function cancelInterview(ctx: AdminContext, interviewId: string, input: ReasonedInput) {
  await inTransaction(async trx => {
    const row = await trx
      .selectFrom('scheduled_interviews')
      .select(['id', 'job_id', 'worker_id', 'employer_id', 'status'])
      .where('id', '=', interviewId)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw AppError.notFound('Interview not found');
    if (row.status !== 'scheduled') throw wrongState('Only an interview that is still scheduled can be cancelled');
    await trx.updateTable('scheduled_interviews').set({ status: 'cancelled', updated_at: sql`now()` }).where('id', '=', interviewId).execute();
    const parties = await interviewsRepo.findParties(interviewId, trx);
    if (row.job_id) {
      await audit({ ...ctx, action: 'cancel_interview', targetType: 'job', targetId: row.job_id, details: { interview_id: interviewId, worker_id: row.worker_id, from: 'scheduled', to: 'cancelled', reason_code: input.reason_code, note: input.note ?? null } }, trx);
    }
    const base = { interviewId, jobTitle: parties?.job_title ?? '', reason: input.note ?? null, reasonCode: input.reason_code };
    await enqueueNotification(trx, { userId: row.worker_id, template: 'interview_cancelled_by_admin', params: { ...base, otherName: parties?.employer_name ?? 'Employer' }, dedupeKey: `${interviewId}:admin` });
    await enqueueNotification(trx, { userId: row.employer_id, template: 'interview_cancelled_by_admin', params: { ...base, otherName: parties?.worker_name ?? 'Candidate' }, dedupeKey: `${interviewId}:admin` });
  });
  return { message: 'Interview cancelled' };
}

/** The invite disappears for the worker. The employer can invite again; the audit row is the record. */
export async function revokeInvite(ctx: AdminContext, inviteId: string, input: ReasonedInput) {
  await inTransaction(async trx => {
    const removed = await trx.deleteFrom('job_invites').where('id', '=', inviteId).returning(['job_id', 'worker_id', 'employer_id']).executeTakeFirst();
    if (!removed) throw AppError.notFound('Invite not found');
    await audit({ ...ctx, action: 'revoke_invite', targetType: 'job', targetId: removed.job_id, details: { invite_id: inviteId, worker_id: removed.worker_id, reason_code: input.reason_code, note: input.note ?? null } }, trx);
  });
  return { message: 'Invite revoked' };
}

export async function excludeMatch(ctx: AdminContext, jobId: string, input: ExcludeMatchInput) {
  await inTransaction(async trx => {
    await lockedJob(trx, jobId);
    const worker = await trx.selectFrom('worker_profiles').select('user_id').where('user_id', '=', input.worker_id).executeTakeFirst();
    if (!worker) throw AppError.notFound('Worker not found');
    const inserted = await trx
      .insertInto('job_match_exclusions')
      .values({ job_id: jobId, worker_id: input.worker_id, excluded_by: ctx.adminId, reason_code: input.reason_code, note: input.note ?? null })
      .onConflict(oc => oc.doNothing())
      .returning('worker_id')
      .executeTakeFirst();
    if (!inserted) return;
    await audit({ ...ctx, action: 'exclude_match', targetType: 'job', targetId: jobId, details: { worker_id: input.worker_id, reason_code: input.reason_code, note: input.note ?? null } }, trx);
  });
  return { message: 'Worker hidden from this job' };
}

export async function includeMatch(ctx: AdminContext, jobId: string, workerId: string) {
  await inTransaction(async trx => {
    const removed = await trx.deleteFrom('job_match_exclusions').where('job_id', '=', jobId).where('worker_id', '=', workerId).returning('worker_id').executeTakeFirst();
    if (!removed) return;
    await audit({ ...ctx, action: 'include_match', targetType: 'job', targetId: jobId, details: { worker_id: workerId } }, trx);
  });
  return { message: 'Worker can be suggested again' };
}

