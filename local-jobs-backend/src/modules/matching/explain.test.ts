import { writeFileSync } from 'node:fs';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { addJob } from '../../../test/helpers/matching';

useSeededDatabase();

const WORKERS = 10_000;
const JOB = 'px-job';

/**
 * 10k workers spread over the 200 biggest cities, so the prefilter has something to cut. Seeding is test
 * setup, not the query under test, so it runs without the app's statement timeout: with the whole suite
 * running in parallel it can take longer than that.
 */
async function seedWorkers(): Promise<void> {
  await db.transaction().execute(async trx => {
    await sql`set local statement_timeout = 0`.execute(trx);
    await sql`
      insert into public.users (id, phone, role, language)
      select 'px-' || g, '96' || lpad(g::text, 8, '0'), 'worker', 'en' from generate_series(1, ${WORKERS}::int) g`.execute(trx);
    await sql`
      with top as (select name, state, row_number() over (order by population desc) as n from public.cities order by population desc limit 200)
      insert into public.worker_profiles (user_id, full_name, city, state, skills, preferred_job_types, experience_years, minimum_salary, verification_status)
      select 'px-' || g, 'Worker ' || g, t.name, t.state,
             case g % 4 when 0 then array['driving','licence'] when 1 then array['welding'] when 2 then array['cooking','cleaning'] else array['driving'] end,
             array[(array['driver','cook','helper','delivery'])[1 + g % 4]], g % 6, 10000 + (g % 8) * 1000, 'approved'
        from generate_series(1, ${WORKERS}::int) g
        join top t on t.n = 1 + g % 200`.execute(trx);
  });
  await sql`analyze public.worker_profiles`.execute(db);
}

/** The body of recommend_workers() with its parameters filled in, so EXPLAIN shows the plan the function really runs. */
async function recommendWorkersPlan(): Promise<string[]> {
  const { rows } = await sql<{ prosrc: string }>`select prosrc from pg_proc where proname = 'recommend_workers'`.execute(db);
  const body = rows[0].prosrc.replace(/p_job_id/g, `'${JOB}'`).replace(/p_limit/g, '20').replace(/p_offset/g, '0');
  const plan = await sql<{ 'QUERY PLAN': string }>`${sql.raw(`explain (analyze, buffers, costs off, timing off, summary on) ${body}`)}`.execute(db);
  return plan.rows.map(r => r['QUERY PLAN']);
}

describe('recommend_workers on a 10k-worker table', () => {
  // The plan is the deterministic guard; wall-clock time depends on the machine and on what else runs.
  // The measured plan (about 550 candidates scored, 19 ms) is in _reports/LAUNCH-M.md.
  it('answers from the prefilter indexes, not a scan of every worker', async () => {
    await addJob(JOB, { city: 'Pune' });
    await seedWorkers();
    const result = await sql<{ worker_id: string }>`select worker_id from public.recommend_workers(${JOB}, 20, 0)`.execute(db);
    expect(result.rows.length).toBeGreaterThan(0);

    const plan = await recommendWorkersPlan();
    if (process.env.MATCHING_EXPLAIN_OUT) writeFileSync(process.env.MATCHING_EXPLAIN_OUT, plan.join('\n'));
    const text = plan.join('\n');
    expect(text).toMatch(/idx_worker_profiles_(geo|city_lower|pref_locations)/);
    expect(text).not.toMatch(/Seq Scan on (public\.)?worker_profiles/);
    // Seeding 10k workers dominates the run time; give it room when the whole suite runs in parallel.
  }, 120_000);
});
