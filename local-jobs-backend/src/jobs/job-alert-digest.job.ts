import { sql } from 'kysely';
import type { Executor } from '../platform/db/db';
import { employerInGoodStanding, notExpired } from '../modules/jobs/repository';
import { istDate } from '../domain/ist';
import { istWeekday } from './period-keys';
import type { JobDefinition } from './types';

const DAY_MS = 86_400_000;
const MONDAY = 1;
const MAX_MATCHES = 20;

type Frequency = 'instant' | 'daily' | 'weekly';

/**
 * Queues one digest for every subscriber of this frequency who has at least one matching new job, in a single
 * statement (m4): each subscriber's matches are counted in a lateral subquery, never in a query per worker.
 * The filters are the alert preferences (an empty list matches all), as the instant alerts apply them. Instant
 * subscribers were alerted to most jobs as they appeared, so for them only jobs the daily cap held back count.
 * The count stops at MAX_MATCHES; the city is the worker's first chosen city, else the newest match's.
 */
async function enqueueDigests(db: Executor, frequency: Frequency, since: Date, periodKey: string): Promise<void> {
  const notAlreadyAlerted =
    frequency === 'instant'
      ? sql`and not exists (select 1 from public.notification_outbox o
                             where o.user_id = p.worker_id and o.template = 'job_alert_instant' and o.dedupe_key = j.id)`
      : sql``;
  await sql`
    insert into public.notification_outbox (user_id, template, params, dedupe_key)
    select p.worker_id, 'job_alert_digest', jsonb_build_object('count', m.n, 'city', coalesce(p.cities[1], m.newest_city)), ${periodKey}
      from public.job_alert_preferences p
      cross join lateral (
        select count(*)::int as n, (array_agg(x.city order by x.created_at desc))[1] as newest_city
          from (
            select j.city, j.created_at
              from public.jobs j
             where j.status = 'open' and j.deleted_at is null and ${notExpired()} and ${employerInGoodStanding()}
               and j.created_at >= ${since}
               and (cardinality(coalesce(p.categories, '{}')) = 0 or j.job_type = any (p.categories))
               and (cardinality(coalesce(p.cities, '{}')) = 0 or j.city = any (p.cities))
               and (cardinality(coalesce(p.employment_types, '{}')) = 0 or j.employment_type = any (p.employment_types))
               and (p.min_salary is null or j.salary_min >= p.min_salary)
               ${notAlreadyAlerted}
             order by j.created_at desc
             limit ${MAX_MATCHES}
          ) x
      ) m
     where p.is_active and p.frequency = ${frequency} and m.n > 0
    on conflict (user_id, template, dedupe_key) where dedupe_key is not null do nothing`.execute(db);
}

/**
 * Sends each worker with alerts one digest of new matching jobs: daily and instant subscribers every morning, weekly
 * subscribers on Mondays. Workers with no match get nothing. The day is the dedupe key, so a rerun is a no-op.
 */
const job: JobDefinition = {
  name: 'job-alert-digest',
  schedule: '0 9 * * *',
  period: istDate,
  async run({ db, now, periodKey }) {
    const batches: { frequency: Frequency; days: number }[] = [
      { frequency: 'daily', days: 1 },
      { frequency: 'instant', days: 1 },
    ];
    if (istWeekday(now) === MONDAY) batches.push({ frequency: 'weekly', days: 7 });
    for (const { frequency, days } of batches) {
      const since = new Date(now.getTime() - days * DAY_MS);
      await enqueueDigests(db, frequency, since, periodKey);
    }
  },
};

export default job;
