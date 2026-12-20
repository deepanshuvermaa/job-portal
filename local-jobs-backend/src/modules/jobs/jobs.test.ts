import { describe, expect, it } from 'vitest';
import { anonymous, as, db, settled, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const newJob = { title: 'Cook', description: 'Cook meals', job_type: 'cook', employment_type: 'full-time', city: 'Pune' };
const jobRow = (id: string) => db.selectFrom('jobs').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

describe('job creation and editing (§3.2 #7)', () => {
  it('ignores status, owner, featuring and counters sent by the client', async () => {
    const res = await as('employer')
      .post('/api/employers/jobs')
      .send({ ...newJob, status: 'open', employer_id: IDS.E2, is_featured: true, views_count: 999, approved_at: '2020-01-01' });
    expect(res.status).toBe(201);
    const job = await jobRow(res.body.data.id);
    expect(job).toMatchObject({ status: 'open', employer_id: IDS.E1, is_featured: false, views_count: 0, approved_at: expect.any(Date) });
    expect(job.approved_by).toBeNull();
  });

  it('defaults the location to the city, and requires a city', async () => {
    const res = await as('employer').post('/api/employers/jobs').send(newJob);
    expect((await jobRow(res.body.data.id)).location).toBe('Pune');
    const { city: _city, ...withoutCity } = newJob;
    expect((await as('employer').post('/api/employers/jobs').send(withoutCity)).status).toBe(400);
  });

  it('publishes at once for every employer, trusted or not', async () => {
    const fresh = await as('employer').post('/api/employers/jobs').send(newJob);
    expect(fresh.body.data).toMatchObject({ status: 'open', moderation_reasons: ['new_employer'] });
    await db.deleteFrom('jobs').where('id', '=', fresh.body.data.id).execute();
    await db.updateTable('employer_profiles').set({ auto_approve_jobs: true, verification_status: 'approved' }).where('user_id', '=', IDS.E1).execute();
    const res = await as('employer').post('/api/employers/jobs').send(newJob);
    expect(res.body.data).toMatchObject({ status: 'open', moderation_reasons: [] });
  });

  it('cannot change status or owner through an edit', async () => {
    await as('employer').put(`/api/employers/jobs/${IDS.J2}`).send({ title: 'Edited', status: 'open', employer_id: IDS.E2 });
    expect(await jobRow(IDS.J2)).toMatchObject({ title: 'Edited', status: 'draft', employer_id: IDS.E1 });
  });

  it('rejects a minimum salary above the maximum', async () => {
    const res = await as('employer').post('/api/employers/jobs').send({ ...newJob, salary_min: 30000, salary_max: 10000 });
    expect(res.status).toBe(400);
  });
});

describe('QA-06: a rejected employer cannot post or reopen a job', () => {
  const reject = () => db.updateTable('employer_profiles').set({ verification_status: 'rejected' }).where('user_id', '=', IDS.E1).execute();

  it('answers 403 EMPLOYER_NOT_IN_GOOD_STANDING on create, template create and reopen, and creates nothing', async () => {
    await as('employer').put(`/api/employers/jobs/${IDS.J4}/close`);
    const before = (await db.selectFrom('jobs').select('id').where('employer_id', '=', IDS.E1).execute()).length;
    await reject();
    for (const res of [
      await as('employer').post('/api/employers/jobs').send(newJob),
      await as('employer').post(`/api/employers/templates/${IDS.T1}/create-job`),
      await as('employer').put(`/api/employers/jobs/${IDS.J4}/reopen`),
    ]) {
      expect([res.status, res.body.code]).toEqual([403, 'EMPLOYER_NOT_IN_GOOD_STANDING']);
    }
    expect((await db.selectFrom('jobs').select('id').where('employer_id', '=', IDS.E1).execute()).length).toBe(before);
  });

  it('lets the employer post again once the rejection is lifted', async () => {
    await db.updateTable('jobs').set({ status: 'closed' }).where('employer_id', '=', IDS.E1).execute();
    await reject();
    await db.updateTable('employer_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.E1).execute();
    expect((await as('employer').post('/api/employers/jobs').send(newJob)).status).toBe(201);
  });
});

describe('pay and age limits (E-10, E-20)', () => {
  const edit = (jobId: string, body: object) => as('employer').put(`/api/employers/jobs/${jobId}`).send(body);

  it('refuses pay below ₹1 and above ₹10,00,000, and accepts the bounds', async () => {
    for (const bad of [0, -5, 1_000_001]) {
      const res = await as('employer').post('/api/employers/jobs').send({ ...newJob, salary_min: bad });
      expect([res.status, res.body.code]).toEqual([400, 'VALIDATION_ERROR']);
    }
    const ok = await as('employer').post('/api/employers/jobs').send({ ...newJob, salary_min: 1, salary_max: 1_000_000 });
    expect(ok.status).toBe(201);
  });

  it('refuses a minimum age above the maximum on create', async () => {
    const res = await as('employer').post('/api/employers/jobs').send({ ...newJob, min_age: 40, max_age: 20 });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({ path: 'min_age' });
  });

  it('judges a one-sided pay edit against the stored other side', async () => {
    await db.updateTable('jobs').set({ salary_min: 10000, salary_max: 15000 }).where('id', '=', IDS.J1).execute();
    const res = await edit(IDS.J1, { salary_min: 99999 });
    expect([res.status, res.body.code]).toEqual([400, 'VALIDATION_ERROR']);
    expect(res.body.errors[0]).toMatchObject({ path: 'salary_min' });
    expect((await edit(IDS.J1, { salary_max: 5000 })).status).toBe(400);
    expect((await edit(IDS.J1, { salary_min: 12000 })).status).toBe(200);
    expect(Number((await jobRow(IDS.J1)).salary_min)).toBe(12000);
  });

  it('judges a one-sided age edit against the stored other side', async () => {
    await db.updateTable('jobs').set({ min_age: 20, max_age: 40 }).where('id', '=', IDS.J1).execute();
    expect((await edit(IDS.J1, { max_age: 18 })).status).toBe(400);
    expect((await edit(IDS.J1, { min_age: 45 })).status).toBe(400);
    expect((await edit(IDS.J1, { min_age: 25 })).status).toBe(200);
  });
});

describe('editing a job that is no longer editable', () => {
  it.each([
    [IDS.J4, 'closed'],
    ['filled', 'filled'],
    ['cancelled', 'cancelled'],
  ])('refuses with 409 for a %s job', async (jobId, status) => {
    if (jobId === status) await db.updateTable('jobs').set({ status }).where('id', '=', IDS.J2).execute();
    const target = jobId === status ? IDS.J2 : jobId;
    const res = await as('employer').put(`/api/employers/jobs/${target}`).send({ title: 'Too late' });
    expect([res.status, res.body.code]).toEqual([409, 'CONFLICT']);
    expect((await jobRow(target)).title).not.toBe('Too late');
  });

  it('returns the resulting status so the form can say whether the job is live', async () => {
    const res = await as('employer').put(`/api/employers/jobs/${IDS.J1}`).send({ working_hours: '9 to 6' });
    expect(res.body.data).toMatchObject({ status: 'open' });
  });
});

describe('plan limit (E-12)', () => {
  it('names the limit the employer is on, so the app can say it', async () => {
    const res = await as('employer').post('/api/employers/jobs').send(newJob);
    expect(res.status).toBe(201);
    const second = await as('employer').post('/api/employers/jobs').send(newJob);
    expect([second.status, second.body.code]).toEqual([403, 'PLAN_LIMIT']);
    expect(second.body.details).toEqual({ limit: 3, free: false });
  });
});

describe('close and reopen cannot bypass moderation', () => {
  it('closing a draft cancels it, and a cancelled job cannot be reopened', async () => {
    await as('employer').put(`/api/employers/jobs/${IDS.J2}/close`);
    expect((await jobRow(IDS.J2)).status).toBe('cancelled');
    const reopen = await as('employer').put(`/api/employers/jobs/${IDS.J2}/reopen`);
    expect([reopen.status, reopen.body.code]).toEqual([409, 'CONFLICT']);
  });

  it('closes and reopens an approved job', async () => {
    await as('employer').put(`/api/employers/jobs/${IDS.J1}/close`);
    expect((await jobRow(IDS.J1)).status).toBe('closed');
    await as('employer').put(`/api/employers/jobs/${IDS.J1}/reopen`);
    expect((await jobRow(IDS.J1)).status).toBe('open');
  });

  it('extends the expiry by the requested days and records when', async () => {
    const before = Date.now();
    const res = await as('employer').put(`/api/employers/jobs/${IDS.J1}/extend`).send({ days: 30 });
    expect(res.status).toBe(200);
    const job = await jobRow(IDS.J1);
    const days = ((job.expiry_date as Date).getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(29.99);
    expect(days).toBeLessThan(30.01);
    expect(job.last_extended_at).toBeInstanceOf(Date);
  });

  it('reports real application and view counts to the owner only', async () => {
    const { n } = await db
      .selectFrom('applications')
      .select(eb => eb.fn.countAll<number>().as('n'))
      .where('job_id', '=', IDS.J1)
      .executeTakeFirstOrThrow();
    const res = await as('employer').get(`/api/employers/jobs/${IDS.J1}/analytics`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ job: { id: IDS.J1 }, totalApplications: n, totalViews: expect.any(Number) });
    expect(Object.keys(res.body.data.applicationStats).sort()).toEqual(['hired', 'pending', 'rejected', 'shortlisted', 'withdrawn']);
    expect((await as('otherEmployer').get(`/api/employers/jobs/${IDS.J1}/analytics`)).status).toBe(403);
  });
});

describe('GET /api/jobs/:jobId (§3.2 #11)', () => {
  it('never returns contact details, even to the owner', async () => {
    for (const res of [await anonymous().get(`/api/jobs/${IDS.J1}`), await as('employer').get(`/api/jobs/${IDS.J1}`)]) {
      expect(res.body.data).not.toHaveProperty('contact_phone');
      expect(res.body.data).not.toHaveProperty('contact_email');
      expect(res.body.data).not.toHaveProperty('contact_person');
      expect(JSON.stringify(res.body.data)).not.toContain('9876500000');
    }
  });

  it('counts a public view atomically but not the owner’s own views', async () => {
    await anonymous().get(`/api/jobs/${IDS.J1}`);
    await as('employer').get(`/api/jobs/${IDS.J1}`);
    await settled();
    expect((await jobRow(IDS.J1)).views_count).toBe(11);
  });

  it('ignores a spoofed x-worker-id header and records the authenticated worker', async () => {
    await as('worker').get(`/api/jobs/${IDS.J1}`).set('x-worker-id', IDS.W2);
    await settled();
    const views = await db.selectFrom('job_views').select('worker_id').where('job_id', '=', IDS.J1).execute();
    expect(views).toEqual([{ worker_id: IDS.W1 }]);
  });
});

describe('job search (§3.2 #14)', () => {
  it('reports the real total and caps the page size at 50', async () => {
    const res = await anonymous().get('/api/workers/jobs/search?limit=500');
    expect(res.body.pagination).toMatchObject({ limit: 50, total: 3 });
    expect(res.body.data.every((job: { status: string }) => job.status === 'open')).toBe(true);
  });

  it('pages without changing the total', async () => {
    const res = await anonymous().get('/api/workers/jobs/search?limit=1&page=2');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.pagination).toMatchObject({ page: 2, limit: 1, total: 3, totalPages: 3 });
  });
});

describe('templates', () => {
  it('ignores fields outside the template allowlist and creates jobs that go live', async () => {
    const created = await as('employer')
      .post('/api/employers/templates')
      .send({ ...newJob, template_name: 'Cook', employer_id: IDS.E2, status: 'open' });
    expect(created.body.data.employer_id).toBe(IDS.E1);
    const job = await as('employer').post(`/api/employers/templates/${created.body.data.id}/create-job`);
    expect(job.body.data.status).toBe('open');
    expect(await jobRow(job.body.data.id)).toMatchObject({ employer_id: IDS.E1, status: 'open', title: 'Cook', moderation_reasons: ['new_employer'] });
  });
});
