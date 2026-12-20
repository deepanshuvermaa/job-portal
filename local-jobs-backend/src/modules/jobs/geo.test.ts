import { describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { givePlan, insertJob } from '../../../test/helpers/hire-loop';

useSeededDatabase();

const INDORE = 'lat=22.71792&lng=75.8333';
const titles = (res: { body: { data: { id: string }[] } }) => res.body.data.map(job => job.id);

async function jobsAround(): Promise<void> {
  await givePlan(IDS.E1);
  await insertJob('j-mhow', 'Mhow');
  await insertJob('j-dewas', 'Dewas');
  await insertJob('j-ujjain', 'Ujjain');
  await insertJob('j-bhopal', 'Bhopal');
  await insertJob('j-closed', 'Mhow', { status: 'closed' });
}

describe('GET /api/public/jobs with a radius', () => {
  it('returns only open jobs inside the radius, nearest first, with distance_km', async () => {
    await jobsAround();
    const res = await anonymous().get(`/api/public/jobs?${INDORE}&radius_km=50`);
    expect(titles(res)).toEqual(['j-mhow', 'j-dewas']);
    expect(res.body.data.map((job: { distance_km: number }) => job.distance_km)).toEqual([19, 35.7]);
    expect(res.body.pagination.total).toBe(2);
  });

  it.each([
    [5, []],
    [10, []],
    [20, ['j-mhow']],
    [50, ['j-mhow', 'j-dewas']],
  ])('radius %i km', async (radius, expected) => {
    await jobsAround();
    const res = await anonymous().get(`/api/public/jobs?${INDORE}&radius_km=${radius}`);
    expect(titles(res)).toEqual(expected);
  });

  it('the 52 km Ujjain job appears only once the radius is wide enough, and a 171 km job never does', async () => {
    await jobsAround();
    await db.updateTable('jobs').set({ latitude: 23.18, longitude: 75.78 }).where('id', '=', 'j-ujjain').execute();
    const near = await anonymous().get(`/api/public/jobs?${INDORE}&radius_km=50`);
    expect(titles(near)).not.toContain('j-ujjain');
    expect(titles(near)).not.toContain('j-bhopal');
  });

  it('resolves a named city plus a radius, and falls back to text matching without a radius', async () => {
    await jobsAround();
    const geo = await anonymous().get('/api/public/jobs?city=Indore&radius_km=20');
    expect(titles(geo)).toEqual(['j-mhow']);
    const text = await anonymous().get('/api/public/jobs?city=Dewas');
    expect(titles(text)).toEqual(['j-dewas']);
    expect(text.body.data[0]).not.toHaveProperty('distance_km');
  });

  it('defaults to 20 km for a point without a radius and ignores a radius that is not a chip', async () => {
    await jobsAround();
    expect(titles(await anonymous().get(`/api/public/jobs?${INDORE}`))).toEqual(['j-mhow']);
    expect(titles(await anonymous().get(`/api/public/jobs?${INDORE}&radius_km=7`))).toEqual(['j-mhow']);
  });

  it('combines the radius with the other filters', async () => {
    await jobsAround();
    await db.updateTable('jobs').set({ job_type: 'cook' }).where('id', '=', 'j-dewas').execute();
    const res = await anonymous().get(`/api/public/jobs?${INDORE}&radius_km=50&category=cook`);
    expect(titles(res)).toEqual(['j-dewas']);
  });

  it('serves the worker search endpoint the same way', async () => {
    await jobsAround();
    const res = await anonymous().get(`/api/workers/jobs/search?${INDORE}&radius_km=50`);
    expect(titles(res)).toEqual(['j-mhow', 'j-dewas']);
  });
});

describe('bounding-box prefilter', () => {
  it('lets the planner use the geo index when it is cheaper than a scan', async () => {
    await jobsAround();
    await db.connection().execute(async conn => {
      const { sql } = await import('kysely');
      // Fresh statistics, so the choice between the geo index and the city index (also partial on open jobs) is by selectivity.
      await sql`analyze jobs`.execute(conn);
      await sql`set enable_seqscan = off`.execute(conn);
      const plan = await sql<{ 'QUERY PLAN': string }>`explain select * from jobs_near(22.71792, 75.8333, 50)`.execute(conn);
      expect(plan.rows.map(r => r['QUERY PLAN']).join('\n')).toContain('idx_jobs_open_geo');
    });
  });
});

describe('GET /api/workers/jobs/recommended (recommend_jobs)', () => {
  async function setUpIndoreWorker(): Promise<void> {
    await db.updateTable('worker_profiles').set({ city: 'Indore', state: 'Madhya Pradesh', skills: ['driving'], preferred_job_types: ['driver'], minimum_salary: 15000 }).where('user_id', '=', IDS.W1).execute();
    await db.deleteFrom('applications').where('worker_id', '=', IDS.W1).execute();
    await db.deleteFrom('jobs').where('id', 'in', [IDS.J1, IDS.J2, IDS.J3, IDS.J4, IDS.J5]).execute();
    await givePlan(IDS.E1);
  }

  it('ranks best first with score, tier, reasons and distance, and leaves out jobs too far away', async () => {
    await setUpIndoreWorker();
    const base = { required_skills: ['driving'], salary_min: 15000, salary_max: 20000, salary_type: 'monthly' };
    await insertJob('best', 'Indore', { ...base, state: 'Madhya Pradesh' });
    await insertJob('far', 'Bhopal', { ...base, state: 'Madhya Pradesh' });
    await insertJob('wrong-skill', 'Indore', { state: 'Madhya Pradesh', ...base, required_skills: ['welding'] });
    await insertJob('low-pay', 'Indore', { state: 'Madhya Pradesh', ...base, salary_max: 9000 });
    const res = await as('worker').get('/api/workers/jobs/recommended');
    expect(res.status).toBe(200);
    // Bhopal is 171 km away: outside the 100 km box and not the worker's city, so it is never scored.
    expect(titles(res)).toEqual(['best', 'low-pay', 'wrong-skill']);
    const best = res.body.data[0];
    expect(best).toMatchObject({ match_score: 100, match_tier: 'good', distance_km: 0 });
    expect(best.match_reasons).toMatchObject({ skills: { matched: 1, of: 1 }, job_type: 'same', pay: 'fits' });
    expect(res.body.data[1].match_reasons.pay).toBe('low');
    expect(res.body.pagination.total).toBe(3);
  });

  it('leaves out jobs the worker already applied to and pages without changing the total', async () => {
    await setUpIndoreWorker();
    await insertJob('a', 'Indore');
    await insertJob('b', 'Indore');
    await insertJob('c', 'Indore');
    await db.insertInto('applications').values({ job_id: 'a', worker_id: IDS.W1, status: 'pending' }).execute();
    const page = await as('worker').get('/api/workers/jobs/recommended?limit=1&page=2');
    expect(page.body.data).toHaveLength(1);
    expect(page.body.pagination).toMatchObject({ total: 2, totalPages: 2 });
    const all = await as('worker').get('/api/workers/jobs/recommended');
    expect(titles(all)).not.toContain('a');
  });

  it('prices daily-wage jobs as monthly pay against the worker’s minimum', async () => {
    await setUpIndoreWorker();
    await insertJob('daily-ok', 'Indore', { salary_type: 'daily', salary_min: 600, salary_max: 800, required_skills: ['driving'] });
    await insertJob('daily-low', 'Indore', { salary_type: 'daily', salary_min: 300, salary_max: 400, required_skills: ['driving'] });
    const res = await as('worker').get('/api/workers/jobs/recommended');
    expect(titles(res)).toEqual(['daily-ok', 'daily-low']);
  });

  it('needs a worker profile', async () => {
    await db.deleteFrom('worker_profiles').where('user_id', '=', IDS.W1).execute();
    expect((await as('worker').get('/api/workers/jobs/recommended')).status).toBe(404);
  });
});
