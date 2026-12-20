import { sql } from 'kysely';
import { columnsOf, db, type Executor } from '../../platform/db/db';
import { offsetOf, type Pagination } from '../../platform/http/pagination';
import { PUBLIC_JOB_COLUMNS } from '../jobs/repository';

const ADMIN_JOB_COLUMNS = [
  ...PUBLIC_JOB_COLUMNS,
  'contact_phone',
  'contact_email',
  'contact_person',
  'approved_at',
  'approved_by',
  'moderation_reasons',
  'moderation_phrases',
  'rejection_reason',
  'rejection_note',
  'rejected_at',
] as const;

export async function listJobs(filters: { city?: string; status?: string; id?: string }, page: Pagination) {
  let base = db.selectFrom('jobs as j').where('j.deleted_at', 'is', null);
  if (filters.id) base = base.where('j.id', '=', filters.id);
  if (filters.city) base = base.where('j.city', '=', filters.city);
  if (filters.status) base = base.where('j.status', '=', filters.status);
  const [rows, count] = await Promise.all([
    base
      .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
      .select([...columnsOf('j', ADMIN_JOB_COLUMNS), 'ep.business_name', 'ep.city as employer_city'])
      .orderBy('j.created_at', 'desc')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    base.select(eb => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
  ]);
  return { rows, total: count.total };
}

/** Locks the job row so two admins deciding at once cannot both act on the status they read. */
export function lockJob(jobId: string, conn: Executor) {
  return conn
    .selectFrom('jobs')
    .select(['id', 'employer_id', 'title', 'status', 'moderation_reasons', 'moderation_phrases'])
    .where('id', '=', jobId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
}

/** False for a banned, removed or rejected employer (public.employer_in_good_standing). */
export async function employerInGoodStanding(employerId: string | null, conn: Executor): Promise<boolean> {
  const { rows } = await sql<{ ok: boolean }>`select public.employer_in_good_standing(${employerId}) as ok`.execute(conn);
  return rows[0]?.ok ?? true;
}

/** Publishes a waiting job. The hold reasons are cleared: they described the draft, and the audit row keeps them. */
export function publishJob(jobId: string, adminId: string, conn: Executor) {
  return conn
    .updateTable('jobs')
    .set({ status: 'open', approved_at: new Date(), approved_by: adminId, moderation_reasons: [], moderation_phrases: [] })
    .where('id', '=', jobId)
    .returning(ADMIN_JOB_COLUMNS)
    .executeTakeFirstOrThrow();
}

/** A live job the admin has looked at: the flags go, the audit row keeps them. */
export function markChecked(jobId: string, adminId: string, conn: Executor) {
  return conn
    .updateTable('jobs')
    .set({ approved_at: new Date(), approved_by: adminId, moderation_reasons: [], moderation_phrases: [] })
    .where('id', '=', jobId)
    .returning(ADMIN_JOB_COLUMNS)
    .executeTakeFirstOrThrow();
}

/** A rejected job keeps status `cancelled` (CONTRACTS A12) plus why, so the employer reads "Rejected: <reason>". */
export function cancelJob(jobId: string, why: { code: string; note: string | null }, conn: Executor) {
  return conn
    .updateTable('jobs')
    .set({ status: 'cancelled', rejection_reason: why.code, rejection_note: why.note, rejected_at: new Date() })
    .where('id', '=', jobId)
    .execute();
}

const REPORT_SELECT = [
  'r.id', 'r.reporter_id', 'r.reported_user_id', 'r.reported_job_id', 'r.reason', 'r.description', 'r.status',
  'r.admin_notes', 'r.resolved_by', 'r.resolved_at', 'r.created_at',
] as const;

/** Reports with the names a moderator needs: who reported, who or what was reported. */
function reportsWithNames(status: string | string[] | undefined) {
  let base = db
    .selectFrom('reports as r')
    .leftJoin('users as ru', 'ru.id', 'r.reporter_id')
    .leftJoin('worker_profiles as rwp', 'rwp.user_id', 'r.reporter_id')
    .leftJoin('employer_profiles as rep', 'rep.user_id', 'r.reporter_id')
    .leftJoin('users as tu', 'tu.id', 'r.reported_user_id')
    .leftJoin('worker_profiles as twp', 'twp.user_id', 'r.reported_user_id')
    .leftJoin('employer_profiles as tep', 'tep.user_id', 'r.reported_user_id')
    .leftJoin('jobs as j', 'j.id', 'r.reported_job_id');
  if (typeof status === 'string') base = base.where('r.status', '=', status);
  else if (status) base = base.where('r.status', 'in', status);
  return base;
}

export async function listReports(status: string | undefined, page: Pagination) {
  const base = reportsWithNames(status);
  const [rows, count] = await Promise.all([
    base
      .select([
        ...REPORT_SELECT,
        'ru.phone as reporter_phone', 'ru.role as reporter_role', sql<string | null>`coalesce(rwp.full_name, rep.business_name)`.as('reporter_name'),
        'tu.phone as reported_phone', 'tu.role as reported_role', sql<string | null>`coalesce(twp.full_name, tep.business_name)`.as('reported_name'),
        'j.title as reported_job_title', 'j.city as reported_job_city', 'j.status as reported_job_status',
      ])
      .orderBy('r.created_at', 'desc')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    base.select(eb => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
  ]);
  return { rows, total: count.total };
}

export function lockReport(reportId: string, conn: Executor) {
  return conn
    .selectFrom('reports')
    .select(['id', 'status', 'reporter_id', 'reported_job_id'])
    .where('id', '=', reportId)
    .forUpdate()
    .executeTakeFirst();
}

export async function closeReport(
  reportId: string,
  update: { status: string; notes?: string | null; adminId: string },
  conn: Executor,
): Promise<void> {
  const final = update.status === 'resolved' || update.status === 'dismissed';
  await conn
    .updateTable('reports')
    .set({
      status: update.status,
      admin_notes: update.notes,
      ...(final ? { resolved_by: update.adminId, resolved_at: new Date() } : {}),
    })
    .where('id', '=', reportId)
    .execute();
}
