import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { insertJob } from '../../../test/helpers/hire-loop';

useSeededDatabase();

const confirm = (persona: 'worker' | 'employer' | 'otherWorker' | 'otherEmployer', id: string = IDS.APP1) =>
  as(persona).post(`/api/applications/${id}/confirm-hire`);
const application = (id: string = IDS.APP1) => db.selectFrom('applications').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
const job = (id = IDS.J1) => db.selectFrom('jobs').select(['status', 'vacancies', 'vacancies_filled']).where('id', '=', id).executeTakeFirstOrThrow();
const outbox = (userId: string, template: string) =>
  db.selectFrom('notification_outbox').select('params').where('user_id', '=', userId).where('template', '=', template).execute();

describe('POST /api/applications/:id/confirm-hire (confirm_hire)', () => {
  it('the first side waits and asks the other side, once', async () => {
    const res = await confirm('employer');
    expect(res.body.data).toEqual({ outcome: 'waiting', job_filled: false });
    expect((await application()).status).toBe('shortlisted');
    expect(await outbox(IDS.W1, 'hire_confirm_request')).toEqual([{ params: { applicationId: IDS.APP1, jobTitle: 'Delivery Driver' } }]);
    expect(await outbox(IDS.E1, 'hire_confirm_request')).toEqual([]);
  });

  it('is idempotent per side: repeating changes and sends nothing more', async () => {
    await confirm('employer');
    const first = await application();
    const again = await confirm('employer');
    expect(again.body.data.outcome).toBe('waiting');
    expect((await application()).hire_confirmed_by_employer_at).toEqual(first.hire_confirmed_by_employer_at);
    expect(await outbox(IDS.W1, 'hire_confirm_request')).toHaveLength(1);
  });

  it('both sides confirmed means hired, one vacancy filled, and both told', async () => {
    await confirm('employer');
    const res = await confirm('worker');
    expect(res.body.data.outcome).toBe('hired');
    expect(await application()).toMatchObject({ status: 'hired' });
    expect((await application()).hired_at).toBeInstanceOf(Date);
    expect(await job()).toMatchObject({ vacancies_filled: 1 });
    expect(await outbox(IDS.W1, 'hired')).toHaveLength(1);
    expect(await outbox(IDS.E1, 'hired')).toHaveLength(1);
    expect(await outbox(IDS.W1, 'hire_confirm_request')).toHaveLength(1);
  });

  it('works in either order and a repeat after hiring is a no-op', async () => {
    await confirm('worker');
    await confirm('employer');
    await confirm('worker');
    await confirm('employer');
    expect(await job()).toMatchObject({ vacancies_filled: 1 });
    expect(await outbox(IDS.W1, 'hired')).toHaveLength(1);
  });

  it('fills the job when the last vacancy is taken, and refuses a hire beyond it', async () => {
    await db.insertInto('users').values({ id: 'w3', phone: '9000000013', role: 'worker', is_active: true }).execute();
    await db.insertInto('applications').values({ id: 'app-w3', job_id: IDS.J1, worker_id: 'w3', status: 'pending', hire_confirmed_by_worker_at: new Date() }).execute();
    await confirm('employer');
    expect((await confirm('worker')).body.data.job_filled).toBe(true);
    expect(await job()).toEqual({ status: 'filled', vacancies: 1, vacancies_filled: 1 });
    const beyond = await as('employer').post('/api/applications/app-w3/confirm-hire');
    expect([beyond.status, beyond.body.code]).toEqual([409, 'JOB_FILLED']);
    expect((await application('app-w3')).status).toBe('rejected');
  });

  it('keeps a multi-vacancy job open until it is full', async () => {
    await db.updateTable('jobs').set({ vacancies: 2 }).where('id', '=', IDS.J1).execute();
    await confirm('employer');
    await confirm('worker');
    expect(await job()).toEqual({ status: 'open', vacancies: 2, vacancies_filled: 1 });
  });

  it('only the two parties may confirm; others see 404', async () => {
    expect((await confirm('otherWorker')).status).toBe(404);
    expect((await confirm('otherEmployer')).status).toBe(404);
    expect((await as('admin').post(`/api/applications/${IDS.APP1}/confirm-hire`)).status).toBe(403);
    expect((await application()).hire_confirmed_by_employer_at).toBeNull();
  });

  it('a rejected application cannot be hired', async () => {
    await db.updateTable('applications').set({ status: 'rejected' }).where('id', '=', IDS.APP1).execute();
    const res = await confirm('employer');
    expect([res.status, res.body.code]).toEqual([409, 'NOT_HIREABLE']);
  });

  it('two confirmations racing for the last vacancy leave exactly one hire', async () => {
    await db.insertInto('users').values({ id: 'w3', phone: '9000000013', role: 'worker', is_active: true }).execute();
    await db.insertInto('applications').values({ id: 'app-w3', job_id: IDS.J1, worker_id: 'w3', status: 'shortlisted', hire_confirmed_by_employer_at: new Date(), hire_confirmed_by_worker_at: new Date() }).execute();
    await db.updateTable('applications').set({ hire_confirmed_by_employer_at: new Date() }).where('id', '=', IDS.APP1).execute();
    const results = await Promise.all([confirm('worker'), as('employer').post('/api/applications/app-w3/confirm-hire')]);
    expect(await job()).toMatchObject({ vacancies_filled: 1, status: 'filled' });
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  });
});

describe('employer application status changes', () => {
  it('shortlisting tells the worker through the outbox, once', async () => {
    await db.updateTable('applications').set({ status: 'pending' }).where('id', '=', IDS.APP1).execute();
    await as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status: 'shortlisted' });
    await as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status: 'shortlisted' });
    expect(await outbox(IDS.W1, 'application_shortlisted')).toEqual([
      { params: { applicationId: IDS.APP1, jobId: IDS.J1, jobTitle: 'Delivery Driver', employerName: 'Acme Logistics' } },
    ]);
  });

  it('a hired candidate cannot be moved to another status', async () => {
    const res = await as('employer').put(`/api/employers/applications/${IDS.APP3}`).send({ status: 'rejected' });
    expect(res.status).toBe(409);
  });

  it('hired through the status route is the employer’s confirmation, not a direct write', async () => {
    await as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status: 'hired' });
    expect((await application()).status).toBe('shortlisted');
    expect((await application()).hire_confirmed_by_employer_at).toBeInstanceOf(Date);
    await confirm('worker');
    expect((await application()).status).toBe('hired');
  });
});

describe('applicants are visible to the employer immediately', () => {
  it('lists a new applicant at once, even from a worker not yet approved, with the application in the outbox', async () => {
    await insertJob('open-new', 'Pune');
    const res = await as('otherWorker').post('/api/workers/jobs/open-new/apply').send({});
    expect(res.status).toBe(201);
    const list = await as('employer').get('/api/employers/jobs/open-new/applications');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ status: 'pending', interview: null, worker_profiles: { full_name: 'Sita Devi', verification_status: 'pending' } });
    expect(await outbox(IDS.E1, 'application_received')).toHaveLength(1);
  });

  it('carries the timeline fields: confirmations and the latest interview', async () => {
    await db.updateTable('scheduled_interviews').set({ application_id: IDS.APP1 }).where('id', '=', IDS.I1).execute();
    const res = await as('worker').get('/api/workers/applications');
    const app = res.body.data.find((a: { id: string }) => a.id === IDS.APP1);
    expect(app).toMatchObject({ hire_confirmed_by_employer_at: null, hire_confirmed_by_worker_at: null, hired_at: null });
    expect(app.interview).toMatchObject({ id: IDS.I1, status: 'scheduled', worker_response: 'pending' });
  });
});

describe('an offer the worker leaves for a week (QE-05)', () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

  it('answers OFFER_LAPSED, clears the confirmation and tells the employer', async () => {
    await db.updateTable('applications').set({ hire_confirmed_by_employer_at: ago(8) }).where('id', '=', IDS.APP1).execute();
    const res = await confirm('worker');
    expect([res.status, res.body.code]).toEqual([409, 'OFFER_LAPSED']);
    expect(await application()).toMatchObject({ status: 'shortlisted', hire_confirmed_by_employer_at: null, hire_confirmed_by_worker_at: null });
    expect(await job()).toMatchObject({ vacancies_filled: 0 });
    expect(await outbox(IDS.E1, 'hire_offer_lapsed')).toHaveLength(1);
  });

  it('still accepts an offer that is 6 days old', async () => {
    await db.updateTable('applications').set({ hire_confirmed_by_employer_at: ago(6) }).where('id', '=', IDS.APP1).execute();
    expect((await confirm('worker')).body.data.outcome).toBe('hired');
  });

  it('lets the employer offer again after a lapse', async () => {
    await db.updateTable('applications').set({ hire_confirmed_by_employer_at: ago(8) }).where('id', '=', IDS.APP1).execute();
    await confirm('worker');
    expect((await confirm('employer')).body.data.outcome).toBe('waiting');
    expect((await confirm('worker')).body.data.outcome).toBe('hired');
  });
});
