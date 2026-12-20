import { columnsOf, db } from '../../platform/db/db';
import { offsetOf, withTotal, type Pagination } from '../../platform/http/pagination';
import { PUBLIC_JOB_COLUMNS } from './repository';

export async function save(workerId: string, jobId: string): Promise<void> {
  await db
    .insertInto('saved_jobs')
    .values({ worker_id: workerId, job_id: jobId })
    .onConflict(oc => oc.columns(['worker_id', 'job_id']).doNothing())
    .execute();
}

export async function unsave(workerId: string, jobId: string): Promise<void> {
  await db.deleteFrom('saved_jobs').where('worker_id', '=', workerId).where('job_id', '=', jobId).execute();
}

export function listForWorker(workerId: string, page: Pagination) {
  const base = db.selectFrom('saved_jobs as s').innerJoin('jobs as j', 'j.id', 's.job_id').where('s.worker_id', '=', workerId).where('j.deleted_at', 'is', null);
  return withTotal(
    base
      .select(['s.id as saved_id', 's.created_at as saved_at', ...columnsOf('j', PUBLIC_JOB_COLUMNS)])
      .orderBy('s.created_at', 'desc')
      .orderBy('s.id', 'desc')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    base.select(eb => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
  );
}

export async function isSaved(workerId: string, jobId: string): Promise<boolean> {
  const row = await db
    .selectFrom('saved_jobs')
    .select('id')
    .where('worker_id', '=', workerId)
    .where('job_id', '=', jobId)
    .executeTakeFirst();
  return Boolean(row);
}
