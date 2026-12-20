/**
 * Builders for the matching suites: extra workers with controllable profiles, and a direct call of match_score().
 */
import { sql } from 'kysely';
import { db } from '../../src/platform/db/db';
import { IDS } from './fixtures';

/** One degree of latitude in km, the same constant geo_distance_km implies. */
const KM_PER_DEGREE = 111.195;

export const PUNE = { latitude: 18.5204, longitude: 73.8567 };

/** A point `km` due north of Pune. */
export const northOfPune = (km: number) => ({ latitude: PUNE.latitude + km / KM_PER_DEGREE, longitude: PUNE.longitude });

let phoneCounter = 0;

export async function addWorker(id: string, profile: Record<string, unknown> = {}, user: Record<string, unknown> = {}): Promise<void> {
  await db
    .insertInto('users')
    .values({ id, phone: `95${String((phoneCounter += 1)).padStart(8, '0')}`, role: 'worker', is_active: true, is_verified: true, language: 'en', ...user })
    .execute();
  await db
    .insertInto('worker_profiles')
    .values({
      user_id: id, full_name: `Worker ${id}`, city: 'Pune', state: 'Maharashtra', skills: ['driving'], preferred_job_types: ['driver'],
      experience_years: 3, minimum_salary: 15000, verification_status: 'approved', ...profile,
    })
    .execute();
}

/** An open Pune driver job of E1 that needs 'driving' and pays 15-20k a month. */
export async function addJob(id: string, extra: Record<string, unknown> = {}): Promise<void> {
  await db
    .insertInto('jobs')
    .values({
      id, employer_id: IDS.E1, title: `Job ${id}`, description: 'Work', job_type: 'driver', employment_type: 'full-time',
      location: 'Hinjewadi', city: 'Pune', state: 'Maharashtra', salary_min: 15000, salary_max: 20000, salary_type: 'monthly',
      required_skills: ['driving'], experience_required: 2, status: 'open', approved_at: new Date(), ...extra,
    })
    .execute();
}

export interface Scored {
  score: number;
  reasons: Record<string, unknown>;
}

export async function matchScore(jobId: string, workerId: string): Promise<Scored> {
  const { rows } = await sql<Scored>`
    select m.score, m.reasons from public.jobs j, public.worker_profiles w, lateral public.match_score(j, w) m
     where j.id = ${jobId} and w.user_id = ${workerId}`.execute(db);
  return rows[0];
}

export async function recommendedWorkers(jobId: string, limit = 50, offset = 0) {
  const { rows } = await sql<{ worker_id: string; score: number; distance_km: number | null; total: number; tier: string; reasons: Record<string, unknown> }>`
    select r.*, public.match_tier(r.score) as tier, m.reasons
      from public.recommend_workers(${jobId}, ${limit}, ${offset}) r
      join public.worker_profiles w on w.user_id = r.worker_id
      join public.jobs j on j.id = ${jobId}
     cross join lateral public.match_score(j, w) m
     order by r.score desc, r.worker_id`.execute(db);
  return rows;
}

export async function recommendedJobs(workerId: string, limit = 50, offset = 0) {
  const { rows } = await sql<{ job_id: string; score: number; distance_km: number | null; total: number; tier: string; reasons: Record<string, unknown> }>`
    select r.*, public.match_tier(r.score) as tier, m.reasons
      from public.recommend_jobs(${workerId}, ${limit}, ${offset}) r
      join public.jobs j on j.id = r.job_id
      join public.worker_profiles w on w.user_id = ${workerId}
     cross join lateral public.match_score(j, w) m
     order by r.score desc, j.created_at desc, r.job_id`.execute(db);
  return rows;
}
