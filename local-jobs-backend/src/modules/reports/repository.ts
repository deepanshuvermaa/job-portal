import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import { offsetOf, withTotal, type Pagination } from '../../platform/http/pagination';

const REPORTER_VIEW = ['id', 'reported_user_id', 'reported_job_id', 'reason', 'description', 'status', 'created_at', 'resolved_at'] as const;

/** Statuses a moderator has not closed; a repeat report is merged into one of these, never into a closed one. */
const OPEN_STATUSES = ['pending', 'investigating', 'reviewed'];

/** One reporter files one report at a time, so the duplicate and daily-limit checks cannot race each other. */
export async function lockReporter(reporterId: string, conn: Executor): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtext(${`report:${reporterId}`}))`.execute(conn);
}

export function findOpenDuplicate(reporterId: string, target: { userId: string | null; jobId: string | null }, conn: Executor) {
  return conn
    .selectFrom('reports')
    .select(REPORTER_VIEW)
    .where('reporter_id', '=', reporterId)
    .where(sql<boolean>`reported_user_id is not distinct from ${target.userId}`)
    .where(sql<boolean>`reported_job_id is not distinct from ${target.jobId}`)
    .where('status', 'in', OPEN_STATUSES)
    .orderBy('created_at', 'desc')
    .executeTakeFirst();
}

export async function countSince(reporterId: string, since: Date, conn: Executor): Promise<number> {
  const row = await conn
    .selectFrom('reports')
    .select(eb => eb.fn.countAll<number>().as('n'))
    .where('reporter_id', '=', reporterId)
    .where('created_at', '>=', since)
    .executeTakeFirstOrThrow();
  return row.n;
}

export function insert(
  report: { reporterId: string; reportedUserId: string | null; reportedJobId: string | null; reason: string; description: string },
  conn: Executor = db,
) {
  return conn
    .insertInto('reports')
    .values({
      reporter_id: report.reporterId,
      reported_user_id: report.reportedUserId,
      reported_job_id: report.reportedJobId,
      reason: report.reason,
      description: report.description,
    })
    .returning(REPORTER_VIEW)
    .executeTakeFirstOrThrow();
}

export function listByReporter(reporterId: string, page: Pagination) {
  const base = db.selectFrom('reports').where('reporter_id', '=', reporterId);
  return withTotal(
    base.select(REPORTER_VIEW).orderBy('created_at', 'desc').orderBy('id', 'desc').limit(page.limit).offset(offsetOf(page)).execute(),
    base.select(eb => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
  );
}
