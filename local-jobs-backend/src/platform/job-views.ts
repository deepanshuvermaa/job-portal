/**
 * Job-page views, counted in batches (#16). Every public job page used to queue its own UPDATE
 * (and INSERT for a worker); a busy page then meant one write per view and an unbounded backlog.
 * Views now collect in memory and go out every few seconds as one UPDATE for all counts and one
 * INSERT for all worker view rows. The buffer is bounded: past the cap a view is not counted,
 * which only makes a best-effort counter slightly low.
 */
import { sql } from 'kysely';
import { db } from './db/db';
import { logger } from './logger';
import { enqueue, onIdle } from './queue';

export interface JobView {
  jobId: string;
  /** Set when the viewer is a signed-in worker: that view is also kept as a row (employer analytics). */
  workerId?: string;
  ip?: string;
  userAgent?: string;
}

/** Distinct jobs, and worker view rows, held between flushes. */
export const JOB_VIEWS_MAX_BUFFERED = 5000;
const FLUSH_AFTER_MS = 5000;

let counts = new Map<string, number>();
type JobViewRow = { jobId: string; workerId: string; ip: string | null; userAgent: string | null };
let rows: JobViewRow[] = [];
let timer: NodeJS.Timeout | null = null;
let dropped = 0;

export function countJobView(view: JobView): void {
  if (!counts.has(view.jobId) && counts.size >= JOB_VIEWS_MAX_BUFFERED) {
    dropped++;
    return;
  }
  counts.set(view.jobId, (counts.get(view.jobId) ?? 0) + 1);
  if (view.workerId && rows.length < JOB_VIEWS_MAX_BUFFERED) {
    rows.push({ jobId: view.jobId, workerId: view.workerId, ip: view.ip ?? null, userAgent: view.userAgent ?? null });
  }
  timer ??= setTimeout(() => {
    timer = null;
    enqueue('job-views', flushJobViews);
  }, FLUSH_AFTER_MS).unref();
}

export const pendingJobViews = () => ({ jobs: counts.size, rows: rows.length });

/** Writes out everything buffered so far: one UPDATE and at most one INSERT. */
export async function flushJobViews(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const batch = counts;
  const viewRows = rows;
  counts = new Map();
  rows = [];
  if (dropped > 0) {
    logger.warn({ dropped }, 'job view buffer full: some views were not counted');
    dropped = 0;
  }
  if (batch.size > 0) {
    const values = sql.join([...batch].map(([id, n]) => sql`(${id}::text, ${n}::int)`));
    await sql`update public.jobs j set views_count = coalesce(j.views_count, 0) + v.n
                from (values ${values}) as v(id, n) where j.id = v.id`.execute(db);
  }
  if (viewRows.length > 0) {
    const values = sql.join(viewRows.map(r => sql`(${r.jobId}::text, ${r.workerId}::text, ${r.ip}::text, ${r.userAgent}::text)`));
    // Joined to jobs so a view of a job deleted in the meantime is skipped, not a failed batch.
    await sql`insert into public.job_views (job_id, worker_id, ip_address, user_agent)
              select v.job_id, v.worker_id, v.ip, v.ua from (values ${values}) as v(job_id, worker_id, ip, ua)
                join public.jobs j on j.id = v.job_id`.execute(db);
  }
}

onIdle(flushJobViews);
