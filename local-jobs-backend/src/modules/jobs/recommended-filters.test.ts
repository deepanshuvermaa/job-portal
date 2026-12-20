import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../app';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { signAccess } from '../../../test/helpers/fixtures';
import { addJob, addWorker } from '../../../test/helpers/matching';

useSeededDatabase();

const W = 'rf-1';
const best = (query: Record<string, string | number> = {}) =>
  request(app).get('/api/workers/jobs/recommended').query(query).set('Authorization', `Bearer ${signAccess(W, 'worker')}`);

async function setUp() {
  await addWorker(W);
  await addJob('rf-driver-1');
  await addJob('rf-driver-2', { created_at: new Date(Date.now() - 86_400_000) });
  await addJob('rf-driver-3', { created_at: new Date(Date.now() - 2 * 86_400_000) });
  await addJob('rf-delivery', { job_type: 'delivery' });
  await addJob('rf-elsewhere', { city: 'Nagpur', state: 'Maharashtra' });
}

describe('QW-04: "best for you" keeps the feed filters and pages', () => {
  it('ranks only the jobs of the chosen type', async () => {
    await setUp();
    const res = await best({ category: 'driver', city: 'Pune' });
    expect(res.status).toBe(200);
    const jobs: { id: string; job_type: string; match_tier: string }[] = res.body.data;
    expect(jobs.every(job => job.job_type === 'driver')).toBe(true);
    expect(jobs.map(job => job.id)).toEqual(expect.arrayContaining(['rf-driver-1', 'rf-driver-2', 'rf-driver-3']));
    expect(jobs.map(job => job.id)).not.toContain('rf-delivery');
    expect(jobs.map(job => job.id)).not.toContain('rf-elsewhere');
  });

  it('pages with a real total, so the app can offer more', async () => {
    await setUp();
    const first = await best({ category: 'driver', city: 'Pune', limit: 1, page: 1 });
    const total = first.body.pagination.total;
    expect(total).toBeGreaterThanOrEqual(3);
    expect(first.body.pagination).toMatchObject({ page: 1, limit: 1, totalPages: total });
    const second = await best({ category: 'driver', city: 'Pune', limit: 1, page: 2 });
    expect(second.body.data).toHaveLength(1);
    expect(second.body.data[0].id).not.toBe(first.body.data[0].id);
  });

  it('leaves out jobs the worker applied to, as without filters', async () => {
    await setUp();
    await db.insertInto('applications').values({ job_id: 'rf-driver-1', worker_id: W, status: 'pending' }).execute();
    const ids = (await best({ category: 'driver', city: 'Pune' })).body.data.map((job: { id: string }) => job.id);
    expect(ids).not.toContain('rf-driver-1');
  });

  it('still ranks the worker\'s whole area when no filter is set', async () => {
    await setUp();
    const ids = (await best()).body.data.map((job: { id: string }) => job.id);
    expect(ids).toEqual(expect.arrayContaining(['rf-driver-1', 'rf-delivery']));
  });
});
