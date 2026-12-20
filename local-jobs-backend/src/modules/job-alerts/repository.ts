import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import type { AlertPreferencesInput } from './schemas';

const PREFERENCE_COLUMNS = ['worker_id', 'categories', 'cities', 'min_salary', 'employment_types', 'is_active', 'frequency', 'updated_at'] as const;

export function find(workerId: string) {
  return db.selectFrom('job_alert_preferences').select(PREFERENCE_COLUMNS).where('worker_id', '=', workerId).executeTakeFirst();
}

export function upsert(workerId: string, input: AlertPreferencesInput) {
  const changes = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
  return db
    .insertInto('job_alert_preferences')
    .values({ ...input, worker_id: workerId })
    // An empty update still needs a SET clause; re-setting the key is a no-op that returns the row.
    .onConflict(oc => oc.column('worker_id').doUpdateSet(Object.keys(changes).length ? changes : { worker_id: workerId }))
    .returning(PREFERENCE_COLUMNS)
    .executeTakeFirstOrThrow();
}

/** Active alert preferences that want a digest at this frequency. */
export function listActive(conn: Executor, frequency: 'instant' | 'daily' | 'weekly') {
  return conn
    .selectFrom('job_alert_preferences')
    .select(PREFERENCE_COLUMNS)
    .where('is_active', '=', true)
    .where('frequency', '=', frequency)
    .execute();
}

export interface InstantRecipient {
  user_id: string;
  /** Null when the worker or the job has no coordinates. */
  distance_km: number | null;
}

/** How a fan-out batch is bounded: the IST day of `now` for the daily cap, and at most `limit` rows. */
export interface FanOutBatch {
  now: Date;
  dailyCap: number;
  limit: number;
}

/** True while the worker has fewer than `cap` instant alerts since midnight IST of `now`'s day (#6: IST everywhere). */
const underDailyCap = (workerId: ReturnType<typeof sql.ref>, batch: FanOutBatch) => sql`(
  select count(*) from public.notification_outbox o
   where o.user_id = ${workerId} and o.template = 'job_alert_instant'
     and o.created_at >= date_trunc('day', ${batch.now}::timestamptz at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
) < ${batch.dailyCap}`;

/**
 * Workers on `instant` alerts for whom this published job matches, who were not already alerted to it and are under
 * the daily cap: one batch of at most `batch.limit`. Each returned worker is alerted by the caller, so the next batch
 * starts where this one ended. Empty preference lists mean "any". Where a worker looks:
 *   - their alert cities, or within `radiusKm` of their profile location (W2-C geo_distance_km); or
 *   - with no alert cities and no location, their profile city.
 * Skills must overlap when both the job and the worker list some, the same leniency recommend_jobs uses.
 * Rows are locked until the batch's transaction ends.
 */
export async function lockInstantRecipients(conn: Executor, jobId: string, radiusKm: number, batch: FanOutBatch): Promise<InstantRecipient[]> {
  const { rows } = await sql<InstantRecipient>`
    select p.worker_id as user_id, d.km as distance_km
      from public.jobs j
     cross join public.job_alert_preferences p
      join public.users u on u.id = p.worker_id and u.is_active and u.deleted_at is null and u.role = 'worker'
      left join public.worker_profiles wp on wp.user_id = p.worker_id and wp.deleted_at is null
     cross join lateral (
       select case when wp.latitude is not null and wp.longitude is not null and j.latitude is not null and j.longitude is not null
                   then public.geo_distance_km(wp.latitude::double precision, wp.longitude::double precision,
                                               j.latitude::double precision, j.longitude::double precision) end as km
     ) d
     where j.id = ${jobId} and j.status = 'open' and j.deleted_at is null
       and p.is_active and p.frequency = 'instant'
       and (cardinality(coalesce(p.categories, '{}')) = 0 or j.job_type = any (p.categories))
       and (cardinality(coalesce(p.employment_types, '{}')) = 0 or j.employment_type = any (p.employment_types))
       and (p.min_salary is null or j.salary_min >= p.min_salary)
       and (
         lower(btrim(j.city)) in (select lower(btrim(c)) from unnest(coalesce(p.cities, '{}')) c)
         or d.km <= ${radiusKm}
         or (cardinality(coalesce(p.cities, '{}')) = 0 and d.km is null and lower(btrim(wp.city)) = lower(btrim(j.city)))
       )
       and (
         coalesce(cardinality(j.required_skills), 0) = 0 or coalesce(cardinality(wp.skills), 0) = 0
         or exists (select 1 from unnest(wp.skills) s where lower(btrim(s)) in (select lower(btrim(r)) from unnest(j.required_skills) r))
       )
       and not exists (select 1 from public.applications a where a.job_id = j.id and a.worker_id = p.worker_id)
       and not exists (select 1 from public.notification_outbox o where o.user_id = p.worker_id and o.template = 'job_alert_instant' and o.dedupe_key = j.id)
       and ${underDailyCap(sql.ref('p.worker_id'), batch)}
     order by p.worker_id
     limit ${batch.limit}
       for update of p`.execute(conn);
  return rows;
}

/**
 * The best-matching workers for a published job (recommend_workers, score `minScore` or more), best first, who have
 * no alert preferences of their own, were not already alerted to this job and are under the daily cap. A worker with
 * preferences is served by lockInstantRecipients (instant), the digests (daily, weekly) or not at all (paused), and
 * their filters are respected. recommend_workers pages by score, so the first `scan` rows are read and the filters
 * applied to those.
 */
export async function matchedRecipients(conn: Executor, jobId: string, minScore: number, scan: number, batch: FanOutBatch): Promise<InstantRecipient[]> {
  const { rows } = await sql<InstantRecipient>`
    select r.worker_id as user_id, r.distance_km
      from public.recommend_workers(${jobId}, ${scan}, 0) r
     where r.score >= ${minScore}
       and not exists (select 1 from public.job_alert_preferences p where p.worker_id = r.worker_id)
       and not exists (select 1 from public.notification_outbox o where o.user_id = r.worker_id and o.template = 'job_alert_instant' and o.dedupe_key = ${jobId})
       and ${underDailyCap(sql.ref('r.worker_id'), batch)}
     order by r.score desc, r.worker_id
     limit ${batch.limit}`.execute(conn);
  return rows;
}

/**
 * Serialises alert fan-out batches, so two jobs fanned out at once cannot both slip a worker under the daily cap.
 * Taken only by the worker's background task, never by a request (#7).
 */
export async function lockFanOut(conn: Executor): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended('match_alerts', 0))`.execute(conn);
}

export function findPublishedJob(conn: Executor, jobId: string) {
  return conn.selectFrom('jobs').select(['id', 'title', 'city']).where('id', '=', jobId).where('status', '=', 'open').where('deleted_at', 'is', null).executeTakeFirst();
}
