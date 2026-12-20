/** Reads and writes behind the admin Job 360 page: everything hanging off one job. */
import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import { employerInGoodStanding } from './moderation.repository';

const PANEL_LIMIT = 100;
const MATCH_LIMIT = 30;

export function findJob360(jobId: string) {
  return db
    .selectFrom('jobs as j')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'j.employer_id')
    .leftJoin('users as eu', 'eu.id', 'j.employer_id')
    .selectAll('j')
    .select([
      'ep.business_name', 'ep.city as employer_city', 'ep.verification_status as employer_verification',
      'eu.phone as employer_phone', 'eu.banned_at as employer_banned_at', 'eu.deleted_at as employer_deleted_at',
      sql<boolean>`public.employer_in_good_standing(j.employer_id)`.as('employer_in_good_standing'),
    ])
    .where('j.id', '=', jobId)
    .where('j.deleted_at', 'is', null)
    .executeTakeFirst();
}

/** Every audit row about this job, including application, interview and invite actions taken through it. */
export function historyOf(jobId: string) {
  return db
    .selectFrom('admin_logs as l')
    .leftJoin('users as au', 'au.id', 'l.admin_id')
    .select(['l.id', 'l.action', 'l.details', 'l.created_at', sql<string | null>`coalesce(au.phone, l.admin_id)`.as('actor_name')])
    .where('l.target_job_id', '=', jobId)
    .orderBy('l.created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

export function applicationsOf(jobId: string) {
  return db
    .selectFrom('applications as a')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'a.worker_id')
    .select(['a.id', 'a.worker_id', 'wp.full_name as worker_name', 'wp.city as worker_city', 'a.status', 'a.closed_reason', 'a.created_at', 'a.status_updated_at'])
    .where('a.job_id', '=', jobId)
    .orderBy('a.created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

export function interviewsOf(jobId: string) {
  return db
    .selectFrom('scheduled_interviews as i')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'i.worker_id')
    .select(['i.id', 'i.application_id', 'i.worker_id', 'wp.full_name as worker_name', 'i.scheduled_at', 'i.interview_type', 'i.status', 'i.worker_response'])
    .where('i.job_id', '=', jobId)
    .orderBy('i.scheduled_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

export function invitesOf(jobId: string) {
  return db
    .selectFrom('job_invites as ji')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'ji.worker_id')
    .select(['ji.id', 'ji.worker_id', 'wp.full_name as worker_name', 'ji.score', 'ji.created_at'])
    .where('ji.job_id', '=', jobId)
    .orderBy('ji.created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

/** The workers the suggested-workers list would show the employer now. Names and scores only, never phones. */
export async function suggestedOf(jobId: string) {
  const { rows } = await sql<{ worker_id: string; worker_name: string | null; worker_city: string | null; score: number; tier: string; distance_km: number | null }>`
    select r.worker_id, wp.full_name as worker_name, wp.city as worker_city, r.score, public.match_tier(r.score) as tier,
           round(r.distance_km::numeric, 1)::float8 as distance_km
      from public.recommend_workers(${jobId}, ${MATCH_LIMIT}, 0) r
      join public.worker_profiles wp on wp.user_id = r.worker_id
     order by r.score desc, r.worker_id`.execute(db);
  return rows;
}

export function exclusionsOf(jobId: string) {
  return db
    .selectFrom('job_match_exclusions as x')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'x.worker_id')
    .select(['x.worker_id', 'wp.full_name as worker_name', 'x.reason_code', 'x.note', 'x.created_at'])
    .where('x.job_id', '=', jobId)
    .orderBy('x.created_at', 'desc')
    .execute();
}

export function reportsAboutJob(jobId: string) {
  return db
    .selectFrom('reports as r')
    .leftJoin('worker_profiles as rwp', 'rwp.user_id', 'r.reporter_id')
    .leftJoin('employer_profiles as rep', 'rep.user_id', 'r.reporter_id')
    .select(['r.id', 'r.reason', 'r.description', 'r.status', 'r.created_at', sql<string | null>`coalesce(rwp.full_name, rep.business_name)`.as('reporter_name')])
    .where('r.reported_job_id', '=', jobId)
    .orderBy('r.created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

export function lockJobFacts(jobId: string, conn: Executor) {
  return conn
    .selectFrom('jobs')
    .select(['id', 'employer_id', 'title', 'description', 'status', 'salary_min', 'salary_max', 'contact_phone', 'contact_email', 'contact_person'])
    .where('id', '=', jobId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
}

export { employerInGoodStanding };
