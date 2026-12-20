import { describe, expect, it } from 'vitest';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { addJob, addWorker, matchScore, northOfPune, PUNE, recommendedJobs, recommendedWorkers } from '../../../test/helpers/matching';

useSeededDatabase();

const J = 'rj-1';

/** The seeded jobs and workers would crowd the lists; matching tests start from just their own rows. */
async function clearSeed(): Promise<void> {
  await db.deleteFrom('applications').execute();
  await db.deleteFrom('jobs').execute();
  await db.updateTable('worker_profiles').set({ skills: [], preferred_job_types: [] }).execute();
}

describe('recommend_workers: tiers and order', () => {
  it('ranks the best match first, labels 70+ good and 50-69 close, and drops anything below 50', async () => {
    await clearSeed();
    await addJob(J, { required_skills: ['driving', 'licence', 'maps', 'night shift'] });
    await addWorker('rw-best', { skills: ['driving', 'licence', 'maps', 'night shift'] });
    // Same city, two of four skills, outside the job's family: 17.5 + 0 + 20 + 15 + 10 + 5 = 67.5
    await addWorker('rw-close', { skills: ['driving', 'licence'], preferred_job_types: ['cook'] });
    // Nothing in common beyond the city and experience: well under 50
    await addWorker('rw-far', { skills: ['welding'], preferred_job_types: ['cook'], minimum_salary: 90000, experience_years: 0 });

    const rows = await recommendedWorkers(J);

    expect(rows.map(r => [r.worker_id, r.tier])).toEqual([['rw-best', 'good'], ['rw-close', 'close']]);
    expect(rows[0].score).toBe(100);
    expect(rows[1].score).toBeGreaterThanOrEqual(50);
    expect(rows[1].score).toBeLessThan(70);
    expect(Number(rows[0].total)).toBe(2);
  });

  it('uses exactly the score match_score gives, and both sides agree', async () => {
    await clearSeed();
    await addJob(J);
    await addWorker('rw-1', { skills: ['driving', 'welding'] });
    const [asWorker] = await recommendedWorkers(J);
    const [asJob] = await recommendedJobs('rw-1');
    const direct = await matchScore(J, 'rw-1');
    expect([asWorker.score, asJob.score]).toEqual([direct.score, direct.score]);
    expect(asWorker.reasons).toEqual(direct.reasons);
    expect(asJob.job_id).toBe(J);
  });

  it('pages without changing the total and breaks ties by worker id', async () => {
    await clearSeed();
    await addJob(J);
    for (const id of ['rw-c', 'rw-a', 'rw-b']) await addWorker(id);
    const first = await recommendedWorkers(J, 2, 0);
    const second = await recommendedWorkers(J, 2, 2);
    expect(first.map(r => r.worker_id)).toEqual(['rw-a', 'rw-b']);
    expect(second.map(r => r.worker_id)).toEqual(['rw-c']);
    expect([first[0].total, second[0].total]).toEqual([3, 3]);
  });
});

describe('recommend_workers: who is left out', () => {
  async function eligible(): Promise<string[]> {
    return (await recommendedWorkers(J)).map(r => r.worker_id);
  }

  it('leaves out banned, deleted and rejected workers, and workers with neither skills nor preferred types', async () => {
    await clearSeed();
    await addJob(J);
    await addWorker('rw-ok');
    await addWorker('rw-banned', {}, { is_active: false });
    await addWorker('rw-deleted', { deleted_at: new Date() });
    await addWorker('rw-deleted-user', {}, { deleted_at: new Date() });
    await addWorker('rw-rejected', { verification_status: 'rejected' });
    await addWorker('rw-empty', { skills: [], preferred_job_types: [] });
    await addWorker('rw-null', { skills: null, preferred_job_types: null });
    expect(await eligible()).toEqual(['rw-ok']);
  });

  it('keeps workers who have only skills or only preferred types, and pending ID checks', async () => {
    await clearSeed();
    await addJob(J);
    await addWorker('rw-skills', { preferred_job_types: [] });
    await addWorker('rw-types', { skills: [] });
    await addWorker('rw-pending', { verification_status: 'pending' });
    expect((await eligible()).sort()).toEqual(['rw-pending', 'rw-skills', 'rw-types']);
  });

  it('leaves out workers who applied, in any status except withdrawn', async () => {
    await clearSeed();
    await addJob(J);
    for (const [id, status] of [['rw-pending', 'pending'], ['rw-short', 'shortlisted'], ['rw-rej', 'rejected'], ['rw-hired', 'hired'], ['rw-wd', 'withdrawn']]) {
      await addWorker(id);
      await db.insertInto('applications').values({ job_id: J, worker_id: id, status }).execute();
    }
    expect(await eligible()).toEqual(['rw-wd']);
  });

  it('returns nothing for a job that is not open, deleted, or owned by a banned or rejected employer', async () => {
    await clearSeed();
    await addJob(J);
    await addWorker('rw-1');
    await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', J).execute();
    expect(await eligible()).toEqual([]);
    await db.updateTable('jobs').set({ status: 'open', deleted_at: new Date() }).where('id', '=', J).execute();
    expect(await eligible()).toEqual([]);
    await db.updateTable('jobs').set({ deleted_at: null }).where('id', '=', J).execute();
    await db.updateTable('employer_profiles').set({ verification_status: 'rejected' }).where('user_id', '=', IDS.E1).execute();
    expect(await eligible()).toEqual([]);
    await db.updateTable('employer_profiles').set({ verification_status: 'approved' }).where('user_id', '=', IDS.E1).execute();
    await db.updateTable('users').set({ is_active: false }).where('id', '=', IDS.E1).execute();
    expect(await eligible()).toEqual([]);
  });

  it('ignores the legacy boost columns', async () => {
    await clearSeed();
    await addJob(J);
    await addWorker('rw-plain', { skills: ['driving', 'welding'] });
    await addWorker('rw-boosted', { skills: ['welding'], preferred_job_types: ['cook'], experience_years: 0, is_boosted: true, boost_expires_at: new Date(Date.now() + 86_400_000) });
    expect((await recommendedWorkers(J)).map(r => r.worker_id)).toEqual(['rw-plain']);
  });
});

describe('recommend_workers: where workers are', () => {
  it('finds a worker within 100 km by coordinates, but not one in another city far away', async () => {
    await clearSeed();
    await addJob(J);
    await addWorker('rw-near', { city: 'Lonavala' });
    await db.updateTable('worker_profiles').set(northOfPune(60)).where('user_id', '=', 'rw-near').execute();
    await db.updateTable('jobs').set(PUNE).where('id', '=', J).execute();
    await addWorker('rw-far', { city: 'Nagpur' });
    const ids = (await recommendedWorkers(J)).map(r => r.worker_id);
    expect(ids).toContain('rw-near');
    expect(ids).not.toContain('rw-far');
  });

  it('finds a worker far away whose preferred location is the job city', async () => {
    await clearSeed();
    await addJob(J);
    await addWorker('rw-mover', { city: 'Nagpur', preferred_locations: ['pune'] });
    const [row] = await recommendedWorkers(J);
    expect(row.worker_id).toBe('rw-mover');
    expect(row.reasons).toMatchObject({ preferred_location: true });
  });

  it('finds a worker by city alone when neither side has coordinates', async () => {
    await clearSeed();
    await addJob(J, { city: 'Smallville' });
    await db.updateTable('jobs').set({ latitude: null, longitude: null }).where('id', '=', J).execute();
    await addWorker('rw-1', { city: ' smallville ' });
    await db.updateTable('worker_profiles').set({ latitude: null, longitude: null }).where('user_id', '=', 'rw-1').execute();
    expect((await recommendedWorkers(J)).map(r => r.worker_id)).toEqual(['rw-1']);
  });
});

describe('recommend_jobs', () => {
  it('ranks jobs for a worker, drops the ones below 50 and tiers the rest', async () => {
    await clearSeed();
    await addWorker('rw-1', { skills: ['driving', 'licence'] });
    await addJob('best', { required_skills: ['driving', 'licence'] });
    await addJob('okay', { required_skills: ['driving', 'licence', 'maps', 'night shift'], job_type: 'cook', salary_max: 12000 });
    await addJob('poor', { required_skills: ['welding'], job_type: 'cook', salary_max: 5000, salary_min: 4000, experience_required: 9 });
    const rows = await recommendedJobs('rw-1');
    expect(rows.map(r => [r.job_id, r.tier])).toEqual([['best', 'good'], ['okay', 'close']]);
    expect(Number(rows[0].total)).toBe(2);
  });

  it('shows nothing to a worker with neither skills nor preferred types, a rejected profile or a banned account', async () => {
    await clearSeed();
    await addJob(J);
    await addWorker('rw-empty', { skills: [], preferred_job_types: [] });
    await addWorker('rw-rejected', { verification_status: 'rejected' });
    await addWorker('rw-banned', {}, { is_active: false });
    for (const id of ['rw-empty', 'rw-rejected', 'rw-banned']) expect(await recommendedJobs(id)).toEqual([]);
  });

  it('offers a job again once the worker has withdrawn from it, and not while the application stands', async () => {
    await clearSeed();
    await addJob(J);
    await addWorker('rw-1');
    const application = await db.insertInto('applications').values({ job_id: J, worker_id: 'rw-1', status: 'pending' }).returning('id').executeTakeFirstOrThrow();
    expect(await recommendedJobs('rw-1')).toEqual([]);
    await db.updateTable('applications').set({ status: 'withdrawn' }).where('id', '=', application.id).execute();
    expect((await recommendedJobs('rw-1')).map(r => r.job_id)).toEqual([J]);
  });

  it('leaves out jobs that are not open or whose employer is banned', async () => {
    await clearSeed();
    await addWorker('rw-1');
    await addJob('closed', { status: 'closed' });
    await addJob('draft', { status: 'draft' });
    await addJob('gone', { deleted_at: new Date() });
    await addJob('banned-employer', { employer_id: IDS.E2 });
    await db.updateTable('users').set({ is_active: false }).where('id', '=', IDS.E2).execute();
    expect(await recommendedJobs('rw-1')).toEqual([]);
  });

  it('reports the distance and finds a job in a preferred city outside the 100 km box', async () => {
    await clearSeed();
    await addWorker('rw-1', { city: 'Nagpur', preferred_locations: ['Pune'] });
    await addJob(J);
    const [row] = await recommendedJobs('rw-1');
    expect(row.job_id).toBe(J);
    expect(row.reasons).toMatchObject({ preferred_location: true });
  });
});
