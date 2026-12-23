import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import { offsetOf, type Pagination } from '../../platform/http/pagination';
import { WORKER_CARD_COLUMNS } from '../public/worker-columns';

/** One page of workers ranked for an open job by recommend_workers(), with whether this employer invited or unlocked each. */
export async function suggestedWorkers(jobId: string, employerId: string, page: Pagination) {
  const ranked = sql<{ worker_id: string; score: number; distance_km: number | null; total: number }>`
    recommend_workers(${jobId}, ${page.limit}, ${offsetOf(page)})`.as('r');
  const rows = await db
    .selectFrom('worker_profiles as wp')
    .innerJoin(ranked, 'r.worker_id', 'wp.user_id')
    .leftJoin('job_invites as ji', join => join.on('ji.job_id', '=', jobId).onRef('ji.worker_id', '=', 'wp.user_id'))
    .leftJoin('contact_unlocks as cu', join => join.on('cu.employer_id', '=', employerId).onRef('cu.worker_id', '=', 'wp.user_id'))
    .select([
      ...WORKER_CARD_COLUMNS,
      'r.score',
      sql<string>`public.match_tier(r.score)`.as('tier'),
      sql<Record<string, unknown>>`(select m.reasons from public.jobs j, lateral public.match_score(j, wp) m where j.id = ${jobId})`.as('reasons'),
      sql<number | null>`round(r.distance_km::numeric, 1)`.as('distance_km'),
      'ji.created_at as invited_at',
      sql<boolean>`cu.id is not null and cu.revoked_at is null`.as('unlocked'),
      'r.total as total_matches',
    ])
    // The order recommend_workers() pages in: good before close, then score plus the worker's trust points.
    .orderBy(sql`r.score >= 70`, 'desc')
    .orderBy(sql`r.score + public.worker_trust_points(wp)`, 'desc')
    .orderBy('wp.user_id')
    .execute();
  return { rows, total: rows[0]?.total_matches ?? 0 };
}

export const INVITES_PER_DAY = 20;

/** send_job_invite(): the daily limit, the state checks and the insert, serialised per employer. */
export async function sendInvite(trx: Executor, employerId: string, jobId: string, workerId: string): Promise<{ created: boolean }> {
  const { rows } = await sql<{ created: boolean }>`select created from send_job_invite(${employerId}, ${jobId}, ${workerId}, ${INVITES_PER_DAY})`.execute(trx);
  return rows[0];
}

export function inviteContext(conn: Executor, jobId: string) {
  return conn
    .selectFrom('jobs as j')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .select(['j.id', 'j.title', 'j.city', 'ep.business_name'])
    .where('j.id', '=', jobId)
    .executeTakeFirst();
}
