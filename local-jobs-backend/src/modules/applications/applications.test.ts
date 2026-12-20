import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const apply = (jobId: string, persona: 'worker' | 'otherWorker' = 'otherWorker') =>
  as(persona).post(`/api/workers/jobs/${jobId}/apply`).send({ cover_letter: 'Interested' });
const statusOf = async (applicationId: string) =>
  (await db.selectFrom('applications').select('status').where('id', '=', applicationId).executeTakeFirstOrThrow()).status;

describe('POST /api/workers/jobs/:jobId/apply (apply_to_job)', () => {
  it('creates the application and enqueues application_received in the same transaction', async () => {
    const res = await apply(IDS.J5);
    expect(res.status).toBe(201);
    expect(res.body.data.application_id).toEqual(expect.any(String));
    const row = await db.selectFrom('notification_outbox').select(['template', 'params']).where('user_id', '=', IDS.E2).executeTakeFirst();
    expect(row).toMatchObject({ template: 'application_received', params: { applicationId: res.body.data.application_id, jobId: IDS.J5, jobTitle: 'Waiter', workerName: 'Sita Devi' } });
  });

  it('maps the SQL errors: ALREADY_APPLIED 409, JOB_NOT_OPEN 409, NOT_FOUND 404', async () => {
    const duplicate = await apply(IDS.J3);
    expect([duplicate.status, duplicate.body.code]).toEqual([409, 'ALREADY_APPLIED']);
    const draft = await apply(IDS.J2);
    expect([draft.status, draft.body.code]).toEqual([409, 'JOB_NOT_OPEN']);
    const missing = await apply('job-does-not-exist');
    expect([missing.status, missing.body.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('stops at the daily limit with 429 DAILY_LIMIT_REACHED', async () => {
    const jobs = Array.from({ length: 11 }, (_, i) => ({
      id: `extra-job-${i}`, employer_id: IDS.E2, title: `Job ${i}`, description: 'd', job_type: 'helper',
      employment_type: 'full-time', location: 'Pune', city: 'Pune', status: 'open',
    }));
    // The employer's plan has to allow this many open jobs; the daily limit is what is under test.
    await db.insertInto('subscriptions').values({ employer_id: IDS.E2, plan: 'growth', credits_per_month: 50, max_active_jobs: 20, price: 1499, status: 'active' }).execute();
    await db.insertInto('jobs').values(jobs).execute();
    const statuses = [];
    for (const job of jobs) statuses.push((await apply(job.id)).status);
    expect(statuses.slice(0, 10).every(s => s === 201)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('employer application management (§3.2 #8)', () => {
  it('lists applicants without contact details or documents', async () => {
    const res = await as('employer').get(`/api/employers/jobs/${IDS.J1}/applications`);
    const applicant = res.body.data[0];
    expect(applicant.worker_profiles.full_name).toBe('Ravi Kumar');
    const text = JSON.stringify(applicant);
    for (const leak of ['9000000001', 'aadhaar', 'cld:', 'resume']) expect(text).not.toContain(leak);
  });

  it('refuses a bulk update that touches another employer’s application, changing nothing', async () => {
    const res = await as('employer')
      .put('/api/employers/applications/bulk')
      .send({ applicationIds: [IDS.APP1, IDS.APP2], status: 'rejected' });
    expect(res.status).toBe(403);
    expect(await statusOf(IDS.APP1)).toBe('shortlisted');
    expect(await statusOf(IDS.APP2)).toBe('pending');
  });

  it('routes /bulk before /:applicationId; hiring is the employer’s half of the confirmation', async () => {
    const res = await as('employer').put('/api/employers/applications/bulk').send({ applicationIds: [IDS.APP1], status: 'hired' });
    expect(res.status).toBe(200);
    expect(await statusOf(IDS.APP1)).toBe('shortlisted');
    const row = await db.selectFrom('applications').select('hire_confirmed_by_employer_at').where('id', '=', IDS.APP1).executeTakeFirstOrThrow();
    expect(row.hire_confirmed_by_employer_at).toBeInstanceOf(Date);
  });

  it('accepts only canonical statuses and never "withdrawn" from an employer', async () => {
    for (const status of ['selected', 'withdrawn', 'interview']) {
      const res = await as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status });
      expect(res.status).toBe(400);
    }
  });

  it('lets an admin update any application', async () => {
    expect((await as('admin').put(`/api/employers/applications/${IDS.APP2}`).send({ status: 'shortlisted' })).status).toBe(200);
  });
});

describe('worker applications', () => {
  it('withdraws only the worker’s own application', async () => {
    expect((await as('otherWorker').delete(`/api/workers/applications/${IDS.APP1}`)).status).toBe(404);
    expect(await statusOf(IDS.APP1)).toBe('shortlisted');
    expect((await as('worker').delete(`/api/workers/applications/${IDS.APP1}`)).status).toBe(200);
    expect(await statusOf(IDS.APP1)).toBe('withdrawn');
  });

  it('shows the worker their applications with job and employer names', async () => {
    const appliedJob = db.selectFrom('applications').select('job_id').where('id', '=', IDS.APP1);
    await db.updateTable('jobs').set({ salary_type: 'monthly' }).where('id', 'in', appliedJob).execute();
    const res = await as('worker').get('/api/workers/applications');
    expect(res.body.data.find((a: { id: string }) => a.id === IDS.APP1).jobs).toMatchObject({
      title: 'Delivery Driver',
      employer_name: 'Acme Logistics',
      salary_type: 'monthly',
    });
  });
});
