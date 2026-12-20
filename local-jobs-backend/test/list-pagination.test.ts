/**
 * #11 (wave 4 audit): the lists that used to return every row now page with the shared
 * `{ data, pagination }` shape, keep their newest-first order, and keep the fields the pages read.
 */
import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from './helpers/db-test';
import { IDS } from './helpers/fixtures';

useSeededDatabase();

const day = (n: number) => new Date(Date.UTC(2026, 0, n));
const ids = (body: { data: { id: string }[] }) => body.data.map(row => row.id);

describe('GET /api/employers/jobs/:jobId/applications', () => {
  it('pages applicants newest first, 20 by default, with worker fields', async () => {
    await db.insertInto('applications').values({ id: 'app-w2-j1', job_id: IDS.J1, worker_id: IDS.W2, status: 'pending' }).execute();
    await db.updateTable('applications').set({ created_at: day(1) }).where('id', '=', IDS.APP1).execute();
    await db.updateTable('applications').set({ created_at: day(2) }).where('id', '=', 'app-w2-j1').execute();

    const first = await as('employer').get(`/api/employers/jobs/${IDS.J1}/applications`).query({ limit: 1 });
    expect(first.status).toBe(200);
    expect(first.body.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(ids(first.body)).toEqual(['app-w2-j1']);
    expect(first.body.data[0].worker_profiles).toHaveProperty('full_name');
    const second = await as('employer').get(`/api/employers/jobs/${IDS.J1}/applications`).query({ page: 2, limit: 1 });
    expect(ids(second.body)).toEqual([IDS.APP1]);
    expect((await as('employer').get(`/api/employers/jobs/${IDS.J1}/applications`)).body.pagination.limit).toBe(20);
  });

  it('drops the old interview columns that nothing reads (#19)', async () => {
    const res = await as('employer').get(`/api/employers/jobs/${IDS.J1}/applications`);
    expect(res.body.data[0]).not.toHaveProperty('interview_scheduled_at');
    expect(res.body.data[0]).not.toHaveProperty('interview_location');
  });

  it('still refuses another employer’s job', async () => {
    expect((await as('otherEmployer').get(`/api/employers/jobs/${IDS.J1}/applications`)).status).toBe(403);
  });
});

describe('GET /api/workers/applications', () => {
  it('pages the worker’s applications newest first, 20 by default, each with its job', async () => {
    await db.updateTable('applications').set({ created_at: day(1) }).where('id', '=', IDS.APP3).execute();
    await db.updateTable('applications').set({ created_at: day(2) }).where('id', '=', IDS.APP1).execute();
    const first = await as('worker').get('/api/workers/applications').query({ limit: 1 });
    expect(first.body.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(ids(first.body)).toEqual([IDS.APP1]);
    expect(first.body.data[0].jobs).toMatchObject({ id: IDS.J1, title: 'Delivery Driver' });
    expect(first.body.data[0]).not.toHaveProperty('interview_location');
    expect(ids((await as('worker').get('/api/workers/applications').query({ page: 2, limit: 1 })).body)).toEqual([IDS.APP3]);
    expect((await as('worker').get('/api/workers/applications')).body.pagination.limit).toBe(20);
  });
});

describe('GET /api/employers/jobs', () => {
  it('pages the employer’s jobs, 50 by default, with a count per status for the dashboard', async () => {
    await db.updateTable('jobs').set({ created_at: day(1) }).where('id', '=', IDS.J4).execute();
    await db.updateTable('jobs').set({ created_at: day(2) }).where('id', '=', IDS.J2).execute();
    await db.updateTable('jobs').set({ created_at: day(3) }).where('id', '=', IDS.J1).execute();
    const first = await as('employer').get('/api/employers/jobs').query({ limit: 2 });
    expect(first.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(ids(first.body)).toEqual([IDS.J1, IDS.J2]);
    expect(first.body.data[0]).toHaveProperty('contact_phone');
    expect(first.body.counts).toEqual({ open: 1, draft: 1, closed: 1 });
    expect(ids((await as('employer').get('/api/employers/jobs').query({ page: 2, limit: 2 })).body)).toEqual([IDS.J4]);
    expect((await as('employer').get('/api/employers/jobs')).body.pagination.limit).toBe(50);
  });
});

describe('GET /api/workers/saved-jobs', () => {
  it('pages saved jobs newest first, 50 by default', async () => {
    await db.insertInto('saved_jobs').values({ worker_id: IDS.W1, job_id: IDS.J3, created_at: day(2) }).execute();
    await db.updateTable('saved_jobs').set({ created_at: day(1) }).where('job_id', '=', IDS.J1).execute();
    const first = await as('worker').get('/api/workers/saved-jobs').query({ limit: 1 });
    expect(first.body.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(first.body.data[0]).toMatchObject({ job_id: IDS.J3, job: { id: IDS.J3 } });
    expect((await as('worker').get('/api/workers/saved-jobs')).body.pagination.limit).toBe(50);
  });
});

describe('GET /api/reports/my', () => {
  it('pages the reporter’s own reports, 50 by default', async () => {
    await db
      .insertInto('reports')
      .values({ id: 'report-w1-2', reporter_id: IDS.W1, reported_job_id: IDS.J5, reason: 'spam', description: 'Fake job', status: 'pending', created_at: day(2) })
      .execute();
    await db.updateTable('reports').set({ created_at: day(1) }).where('id', '=', IDS.R1).execute();
    const first = await as('worker').get('/api/reports/my').query({ limit: 1 });
    expect(first.body.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(ids(first.body)).toEqual(['report-w1-2']);
    expect((await as('worker').get('/api/reports/my')).body.pagination.limit).toBe(50);
    expect((await as('otherWorker').get('/api/reports/my')).body.data).toEqual([]);
  });
});

describe('page cap on public lists (#12)', () => {
  it('refuses a page past 200 on public search and the public job list', async () => {
    const tooDeep = { page: 100000 };
    expect((await as('worker').get('/api/workers/jobs/search').query(tooDeep)).status).toBe(400);
    expect((await as('worker').get('/api/public/jobs').query(tooDeep)).status).toBe(400);
    expect((await as('worker').get('/api/public/jobs').query({ page: 200 })).status).toBe(200);
  });
});

describe('admin lists have their own, much higher ceiling (#12 follow-up)', () => {
  it('serves an admin page past the public cap', async () => {
    for (const path of ['/api/admin/audit-logs', '/api/admin/users', '/api/admin/reviews', '/api/admin/jobs/all', '/api/admin/reports']) {
      const res = await as('admin').get(path).query({ page: 201 });
      expect([path, res.status]).toEqual([path, 200]);
      expect(res.body.pagination.page).toBe(201);
    }
  });

  it('still refuses an admin page past the admin ceiling', async () => {
    expect((await as('admin').get('/api/admin/audit-logs').query({ page: 100_001 })).status).toBe(400);
  });

  it('keeps the public cap for user-facing lists', async () => {
    expect((await as('employer').get('/api/employers/jobs').query({ page: 201 })).status).toBe(400);
  });
});

describe('GET /api/employers/jobs/:jobId (one job for the editor, #11 follow-up)', () => {
  it('gives the owner the job with its owner-only fields', async () => {
    const res = await as('employer').get(`/api/employers/jobs/${IDS.J2}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: IDS.J2, status: 'draft' });
    expect(res.body.data).toHaveProperty('contact_phone');
  });

  it('refuses another employer, a worker, and a job that does not exist', async () => {
    expect((await as('otherEmployer').get(`/api/employers/jobs/${IDS.J2}`)).status).toBe(403);
    expect((await as('worker').get(`/api/employers/jobs/${IDS.J2}`)).status).toBe(403);
    expect((await as('employer').get('/api/employers/jobs/no-such-job')).status).toBe(404);
  });
});

