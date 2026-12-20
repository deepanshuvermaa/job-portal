import pg from 'pg';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../app';
import { logger } from '../../platform/logger';
import expireHireOffers from '../../jobs/expire-hire-offers.job';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, signAccess } from '../../../test/helpers/fixtures';
import { hoursFromNow, insertInterview, insertJob } from '../../../test/helpers/hire-loop';
import { mapDbError } from '../../platform/db/db';
import { istDate } from '../../domain/ist';
import { sql } from 'kysely';

useSeededDatabase();

const apply = (persona: 'worker' | 'otherWorker', jobId: string, body: object = {}) => as(persona).post(`/api/workers/jobs/${jobId}/apply`).send(body);
const application = (id: string) => db.selectFrom('applications').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
const outbox = (userId: string, template: string) =>
  db.selectFrom('notification_outbox').select('params').where('user_id', '=', userId).where('template', '=', template).execute();
const credits = async () => (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', IDS.E1).executeTakeFirstOrThrow()).credits_remaining;

async function addWorkers(count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, (_, i) => `race-worker-${i}`);
  await db.insertInto('users').values(ids.map((id, i) => ({ id, phone: `910000000${i}`, role: 'worker', is_active: true }))).execute();
  return ids;
}
const applyAs = (userId: string, jobId: string) =>
  request(app).post(`/api/workers/jobs/${jobId}/apply`).set('Authorization', `Bearer ${signAccess(userId, 'worker')}`).send({});

describe('W-01: concurrent applies never end in a 500', () => {
  it('four different workers applying to one job at once all get 201', async () => {
    const workers = await addWorkers(4);
    for (let round = 0; round < 3; round++) {
      const jobId = `race-job-${round}`;
      await insertJob(jobId, 'Pune');
      const results = await Promise.all(workers.map(id => applyAs(id, jobId)));
      expect(results.map(r => r.status)).toEqual([201, 201, 201, 201]);
    }
    expect((await db.selectFrom('jobs').select('applications_count').where('id', '=', 'race-job-0').executeTakeFirstOrThrow()).applications_count).toBe(4);
  });

  it('one worker double- or triple-tapping gets one 201 and 409 for the rest', async () => {
    const [worker] = await addWorkers(1);
    for (let round = 0; round < 3; round++) {
      const jobId = `tap-job-${round}`;
      await insertJob(jobId, 'Pune');
      const results = await Promise.all([applyAs(worker, jobId), applyAs(worker, jobId), applyAs(worker, jobId)]);
      expect(results.map(r => r.status).sort()).toEqual([201, 409, 409]);
    }
  });

  it('maps a deadlock or serialisation failure to a retryable 503 TRY_AGAIN', () => {
    for (const code of ['40P01', '40001']) {
      const error = Object.assign(new pg.DatabaseError('deadlock detected', 0, 'error'), { code });
      expect(mapDbError(error)).toMatchObject({ code: 'TRY_AGAIN', status: 503 });
    }
  });
});

describe('W-02: applying again after withdrawing', () => {
  const withdraw = () => as('worker').delete(`/api/workers/applications/${IDS.APP1}`);

  it('is-applied says applied for a live application and not applied, with the status, once withdrawn', async () => {
    expect((await as('worker').get(`/api/workers/jobs/${IDS.J1}/is-applied`)).body.data).toEqual({ applied: true, status: 'shortlisted' });
    await withdraw();
    expect((await as('worker').get(`/api/workers/jobs/${IDS.J1}/is-applied`)).body.data).toEqual({ applied: false, status: 'withdrawn' });
    expect((await as('worker').get(`/api/workers/jobs/${IDS.J5}/is-applied`)).body.data).toEqual({ applied: false, status: null });
  });

  it('revives the same row as a fresh pending application and tells the employer again', async () => {
    const before = await application(IDS.APP1);
    await withdraw();
    const res = await apply('worker', IDS.J1, { cover_letter: 'Back again' });
    expect([res.status, res.body.data.application_id]).toEqual([201, IDS.APP1]);
    const after = await application(IDS.APP1);
    expect(after).toMatchObject({ status: 'pending', cover_letter: 'Back again', closed_reason: null, hire_confirmed_by_employer_at: null });
    expect(after.applied_at!.getTime()).toBeGreaterThan(before.applied_at!.getTime());
    expect(await outbox(IDS.E1, 'application_received')).toHaveLength(1);
    await withdraw();
    await apply('worker', IDS.J1);
    expect(await outbox(IDS.E1, 'application_received')).toHaveLength(2);
  });

  it('tells the worker again when a re-applied application is shortlisted again, once per apply', async () => {
    const shortlist = () => as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status: 'shortlisted' });
    await db.updateTable('applications').set({ status: 'pending' }).where('id', '=', IDS.APP1).execute();
    await shortlist();
    await shortlist();
    expect(await outbox(IDS.W1, 'application_shortlisted')).toHaveLength(1);
    await withdraw();
    await apply('worker', IDS.J1);
    await shortlist();
    await shortlist();
    expect(await outbox(IDS.W1, 'application_shortlisted')).toHaveLength(2);
  });

  it('a live application still answers ALREADY_APPLIED, and a withdrawn one on a closed job JOB_NOT_OPEN', async () => {
    expect((await apply('worker', IDS.J1)).body.code).toBe('ALREADY_APPLIED');
    await db.updateTable('applications').set({ status: 'withdrawn' }).where('id', '=', IDS.APP3).execute();
    expect((await apply('worker', IDS.J4)).body.code).toBe('JOB_NOT_OPEN');
  });

  it('counts against the daily limit of the IST day (#6)', async () => {
    await withdraw();
    await db.insertInto('application_limits').values({ worker_id: IDS.W1, application_date: istDate(new Date()), application_count: 10 }).onConflict(oc => oc.doNothing()).execute();
    const res = await apply('worker', IDS.J1);
    expect([res.status, res.body.code]).toEqual([429, 'DAILY_LIMIT_REACHED']);
    expect((await application(IDS.APP1)).status).toBe('withdrawn');
  });

  it('records each application on the IST day, not the UTC one (#6)', async () => {
    await withdraw();
    expect((await apply('worker', IDS.J1)).status).toBe(201);
    const { rows } = await sql<{ application_date: string; ist_today: string }>`
      select l.application_date::text, (now() at time zone 'Asia/Kolkata')::date::text as ist_today
        from application_limits l where l.worker_id = ${IDS.W1}`.execute(db);
    expect(rows).toHaveLength(1);
    expect(rows[0].application_date).toBe(rows[0].ist_today);
  });
});

describe('A-03: jobs of an employer who is not in good standing', () => {
  it.each([
    ['banned', () => db.updateTable('users').set({ is_active: false }).where('id', '=', IDS.E2).execute()],
    ['removed', () => db.updateTable('users').set({ deleted_at: new Date() }).where('id', '=', IDS.E2).execute()],
    ['rejected', () => db.updateTable('employer_profiles').set({ verification_status: 'rejected' }).where('user_id', '=', IDS.E2).execute()],
  ])('refuses an apply to a %s employer’s open job with JOB_NOT_OPEN', async (_name, change) => {
    await change();
    const res = await apply('worker', IDS.J5);
    expect([res.status, res.body.code]).toEqual([409, 'JOB_NOT_OPEN']);
    expect(await db.selectFrom('applications').select('id').where('job_id', '=', IDS.J5).execute()).toEqual([]);
  });
});

describe('W-08: the apply message limit', () => {
  it('refuses a message over 500 characters and accepts exactly 500', async () => {
    const tooLong = await apply('worker', IDS.J5, { cover_letter: 'a'.repeat(501) });
    expect(tooLong.status).toBe(400);
    expect((await apply('worker', IDS.J5, { cover_letter: 'a'.repeat(500) })).status).toBe(201);
  });
});

describe('E-05: a hired worker cannot withdraw', () => {
  it('answers 409 ALREADY_HIRED and leaves the hire in place', async () => {
    const res = await as('worker').delete(`/api/workers/applications/${IDS.APP3}`);
    expect([res.status, res.body.code]).toEqual([409, 'ALREADY_HIRED']);
    expect((await application(IDS.APP3)).status).toBe('hired');
  });
});

describe('E-07: withdrawn applications', () => {
  it('the employer cannot change one: 409 APPLICATION_WITHDRAWN, single and bulk, and the worker gets no notice', async () => {
    await as('worker').delete(`/api/workers/applications/${IDS.APP1}`);
    const single = await as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status: 'rejected' });
    expect([single.status, single.body.code]).toEqual([409, 'APPLICATION_WITHDRAWN']);
    const bulk = await as('employer').put('/api/employers/applications/bulk').send({ applicationIds: [IDS.APP1], status: 'rejected' });
    expect([bulk.status, bulk.body.code]).toEqual([409, 'APPLICATION_WITHDRAWN']);
    expect((await application(IDS.APP1)).status).toBe('withdrawn');
    expect(await outbox(IDS.W1, 'application_rejected')).toEqual([]);
  });

  it('withdrawing cancels the scheduled interview with no refund and tells the employer once', async () => {
    const before = await credits();
    await db.updateTable('scheduled_interviews').set({ application_id: IDS.APP1 }).where('id', '=', IDS.I1).execute();
    expect((await db.selectFrom('scheduled_interviews').select('status').where('id', '=', IDS.I1).executeTakeFirstOrThrow()).status).toBe('scheduled');
    await as('worker').delete(`/api/workers/applications/${IDS.APP1}`);
    expect((await db.selectFrom('scheduled_interviews').select('status').where('id', '=', IDS.I1).executeTakeFirstOrThrow()).status).toBe('cancelled');
    expect(await credits()).toBe(before);
    expect(await outbox(IDS.E1, 'application_withdrawn')).toEqual([
      { params: { applicationId: IDS.APP1, jobId: IDS.J1, jobTitle: 'Delivery Driver', workerName: 'Ravi Kumar' } },
    ]);
    expect((await as('worker').delete(`/api/workers/applications/${IDS.APP1}`)).status).toBe(404);
    expect(await outbox(IDS.E1, 'application_withdrawn')).toHaveLength(1);
  });
});

describe('E-06 / W-04: a hire that fills the job', () => {
  /** A second worker's application on J1, with the employer's offer already made. */
  async function secondOffer() {
    await db.insertInto('applications').values({ id: 'app-w2-j1', job_id: IDS.J1, worker_id: IDS.W2, status: 'shortlisted', hire_confirmed_by_employer_at: new Date() }).execute();
    await insertInterview('77777777-7777-4777-8777-777777777777', hoursFromNow(48), false);
    await db.updateTable('scheduled_interviews').set({ application_id: 'app-w2-j1', worker_id: IDS.W2 }).where('id', '=', '77777777-7777-4777-8777-777777777777').execute();
  }
  const fillJob = async () => {
    await as('employer').post(`/api/applications/${IDS.APP1}/confirm-hire`);
    return as('worker').post(`/api/applications/${IDS.APP1}/confirm-hire`);
  };

  it('closes the other waiting applications in the same transaction, with the reason, and tells each worker', async () => {
    await secondOffer();
    expect((await fillJob()).body.data).toEqual({ outcome: 'hired', job_filled: true });
    expect(await application('app-w2-j1')).toMatchObject({ status: 'rejected', closed_reason: 'job_filled' });
    expect((await db.selectFrom('scheduled_interviews').select('status').where('id', '=', '77777777-7777-4777-8777-777777777777').executeTakeFirstOrThrow()).status).toBe('cancelled');
    expect(await outbox(IDS.W2, 'application_closed')).toEqual([{ params: { applicationId: 'app-w2-j1', jobTitle: 'Delivery Driver', reason: 'job_filled' } }]);
    expect((await application(IDS.APP1)).status).toBe('hired');
  });

  it('a second worker accepting afterwards gets 409 JOB_FILLED, and the list shows the reason', async () => {
    await secondOffer();
    await fillJob();
    const res = await as('otherWorker').post('/api/applications/app-w2-j1/confirm-hire');
    expect([res.status, res.body.code, res.body.error]).toEqual([409, 'JOB_FILLED', 'This job has been filled']);
    const list = await as('otherWorker').get('/api/workers/applications');
    expect(list.body.data.find((a: { id: string }) => a.id === 'app-w2-j1')).toMatchObject({ status: 'rejected', closed_reason: 'job_filled' });
  });

  it('confirming on a closed job answers JOB_FILLED, not the apply wording', async () => {
    await db.insertInto('applications').values({ id: 'app-w2-j4', job_id: IDS.J4, worker_id: IDS.W2, status: 'shortlisted', hire_confirmed_by_employer_at: new Date() }).execute();
    const res = await as('otherWorker').post('/api/applications/app-w2-j4/confirm-hire');
    expect([res.status, res.body.code]).toEqual([409, 'JOB_FILLED']);
  });

  it('a job with a vacancy left closes nothing', async () => {
    await secondOffer();
    await db.updateTable('jobs').set({ vacancies: 2 }).where('id', '=', IDS.J1).execute();
    await fillJob();
    expect((await application('app-w2-j1')).status).toBe('shortlisted');
  });
});

describe('E-06: unanswered hire offers lapse after 7 days', () => {
  const run = (now: Date) => expireHireOffers.run({ db, log: logger, now, periodKey: expireHireOffers.period(now) });
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

  it('clears the employer confirmation, keeps the application, tells the employer, and is idempotent', async () => {
    await db.updateTable('applications').set({ hire_confirmed_by_employer_at: daysAgo(8) }).where('id', '=', IDS.APP1).execute();
    await run(new Date());
    await run(new Date());
    expect(await application(IDS.APP1)).toMatchObject({ status: 'shortlisted', hire_confirmed_by_employer_at: null });
    expect(await outbox(IDS.E1, 'hire_offer_lapsed')).toEqual([
      { params: { applicationId: IDS.APP1, jobId: IDS.J1, jobTitle: 'Delivery Driver', workerName: 'Ravi Kumar' } },
    ]);
  });

  it('leaves a fresh offer and an answered one alone', async () => {
    await db.updateTable('applications').set({ hire_confirmed_by_employer_at: daysAgo(6) }).where('id', '=', IDS.APP1).execute();
    await db.updateTable('applications').set({ hire_confirmed_by_employer_at: daysAgo(9), hire_confirmed_by_worker_at: daysAgo(8) }).where('id', '=', IDS.APP2).execute();
    await run(new Date());
    expect((await application(IDS.APP1)).hire_confirmed_by_employer_at).not.toBeNull();
    expect((await application(IDS.APP2)).hire_confirmed_by_employer_at).not.toBeNull();
    expect(await outbox(IDS.E1, 'hire_offer_lapsed')).toEqual([]);
  });
});

describe('E-11: rejecting tells the worker through the catalog', () => {
  it('enqueues application_rejected with the employer’s note, once, and no generic notice', async () => {
    const reject = (notes?: string) => as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status: 'rejected', employer_notes: notes });
    await reject('Need night shift');
    await reject('Need night shift');
    expect(await outbox(IDS.W1, 'application_rejected')).toEqual([
      { params: { applicationId: IDS.APP1, jobId: IDS.J1, jobTitle: 'Delivery Driver', employerName: 'Acme Logistics', note: 'Need night shift' } },
    ]);
    expect(await outbox(IDS.W1, 'generic_notice')).toEqual([]);
  });

  it('bulk rejection without a note carries note null', async () => {
    await as('employer').put('/api/employers/applications/bulk').send({ applicationIds: [IDS.APP1], status: 'rejected' });
    expect(await outbox(IDS.W1, 'application_rejected')).toMatchObject([{ params: { note: null } }]);
  });
});

describe('A-18: saving a job that is not open', () => {
  it.each([IDS.J4, IDS.J2])('refuses job %s with 409 JOB_NOT_OPEN, and saving an open job still works', async jobId => {
    const res = await as('worker').post(`/api/workers/jobs/${jobId}/save`);
    expect([res.status, res.body.code]).toEqual([409, 'JOB_NOT_OPEN']);
    expect((await as('worker').post(`/api/workers/jobs/${IDS.J5}/save`)).status).toBe(201);
  });
});

describe('W-11: a closed job stays readable for the worker who saved or applied to it', () => {
  it('shows the closed job to its applicant and to a worker who saved it, but not to a stranger', async () => {
    const applicant = await as('worker').get(`/api/jobs/${IDS.J4}`);
    expect([applicant.status, applicant.body.data.status]).toEqual([200, 'closed']);
    expect((await as('otherWorker').get(`/api/jobs/${IDS.J4}`)).status).toBe(404);
    await db.insertInto('saved_jobs').values({ worker_id: IDS.W2, job_id: IDS.J4 }).execute();
    expect((await as('otherWorker').get(`/api/jobs/${IDS.J4}`)).status).toBe(200);
  });

  it('never shows a draft to a worker', async () => {
    await db.insertInto('saved_jobs').values({ worker_id: IDS.W2, job_id: IDS.J2 }).execute();
    expect((await as('otherWorker').get(`/api/jobs/${IDS.J2}`)).status).toBe(404);
  });
});

describe('E-07: the employer still sees a worker who withdrew, read-only', () => {
  it('lists the withdrawn application with its status', async () => {
    await as('worker').delete(`/api/workers/applications/${IDS.APP1}`);
    const list = await as('employer').get(`/api/employers/jobs/${IDS.J1}/applications`);
    expect(list.body.data.map((a: { id: string; status: string }) => [a.id, a.status])).toEqual([[IDS.APP1, 'withdrawn']]);
  });
});
