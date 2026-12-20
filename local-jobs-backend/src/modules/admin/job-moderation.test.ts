import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const reject = (jobId: string, body: object = { reason_code: 'looks_like_scam' }) => as('admin').put(`/api/admin/jobs/${jobId}/reject`).send(body);
const jobRow = (id: string) =>
  db.selectFrom('jobs').select(['status', 'rejection_reason', 'rejection_note', 'rejected_at', 'moderation_reasons']).where('id', '=', id).executeTakeFirstOrThrow();
const outbox = (userId: string, template: string) =>
  db.selectFrom('notification_outbox').select('params').where('user_id', '=', userId).where('template', '=', template).execute();

describe('rejecting a job (A-10)', () => {
  it('needs a reason code', async () => {
    expect((await reject(IDS.J2, {})).status).toBe(400);
    expect((await reject(IDS.J2, { reason_code: 'because' })).status).toBe(400);
    expect((await jobRow(IDS.J2)).status).toBe('draft');
  });

  it('takes a live job down, keeps status cancelled, stores why and tells the employer in the reason code', async () => {
    const res = await reject(IDS.J1, { reason_code: 'asks_for_money', note: 'Asks for Rs 500' });
    expect(res.status).toBe(200);
    expect(await jobRow(IDS.J1)).toMatchObject({ status: 'cancelled', rejection_reason: 'asks_for_money', rejection_note: 'Asks for Rs 500', rejected_at: expect.any(Date) });
    expect(await outbox(IDS.E1, 'job_rejected')).toEqual([
      { params: { jobId: IDS.J1, jobTitle: 'Delivery Driver', reason: 'Asks for Rs 500', reasonCode: 'asks_for_money' } },
    ]);
    const log = await db.selectFrom('admin_logs').select('details').where('action', '=', 'reject_job').executeTakeFirstOrThrow();
    expect(log.details).toMatchObject({ from: 'open', to: 'cancelled', reason_code: 'asks_for_money', note: 'Asks for Rs 500' });
  });

  it('closes the waiting applications as job_removed', async () => {
    await reject(IDS.J1);
    const app = await db.selectFrom('applications').select(['status', 'closed_reason']).where('id', '=', IDS.APP1).executeTakeFirstOrThrow();
    expect(app).toEqual({ status: 'rejected', closed_reason: 'job_removed' });
    expect(await outbox(IDS.W1, 'application_closed')).toHaveLength(1);
  });

  it('refuses a job that is already closed or cancelled', async () => {
    expect((await reject(IDS.J4)).status).toBe(409);
    await reject(IDS.J2);
    expect((await reject(IDS.J2)).status).toBe(409);
    expect((await reject('no-such-job')).status).toBe(404);
  });
});

describe('approving a job (A-10)', () => {
  it('only publishes a job that is waiting', async () => {
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/approve`)).status).toBe(409);
    await reject(IDS.J2);
    const reopened = await as('admin').put(`/api/admin/jobs/${IDS.J2}/approve`);
    expect(reopened.status).toBe(409);
    expect((await jobRow(IDS.J2)).status).toBe('cancelled');
  });

  it('clears the hold reasons and keeps them in the audit row', async () => {
    await db.updateTable('jobs').set({ moderation_reasons: ['risky_phrase'], moderation_phrases: ['registration fee'] }).where('id', '=', IDS.J2).execute();
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J2}/approve`)).status).toBe(200);
    expect(await jobRow(IDS.J2)).toMatchObject({ status: 'open', moderation_reasons: [] });
    const log = await db.selectFrom('admin_logs').select('details').where('action', '=', 'approve_job').executeTakeFirstOrThrow();
    expect(log.details).toMatchObject({ from: 'draft', to: 'open', held_for: ['risky_phrase'] });
  });
});

describe('employers out of good standing (A-03)', () => {
  const visible = async (jobId: string) => (await anonymous().get(`/api/jobs/${jobId}`)).status === 200;
  const inSearch = async (jobId: string) => (await anonymous().get('/api/workers/jobs/search')).body.data.some((j: { id: string }) => j.id === jobId);
  const inPublicList = async (jobId: string) => (await anonymous().get('/api/public/jobs')).body.data.some((j: { id: string }) => j.id === jobId);

  it('hides a banned employer’s jobs from search, detail and the public list, and restores them on unban', async () => {
    expect([await visible(IDS.J3), await inSearch(IDS.J3), await inPublicList(IDS.J3)]).toEqual([true, true, true]);
    await as('admin').put(`/api/admin/users/${IDS.E2}/ban`);
    expect([await visible(IDS.J3), await inSearch(IDS.J3), await inPublicList(IDS.J3)]).toEqual([false, false, false]);
    expect((await anonymous().get(`/api/public/jobs/${IDS.J3}`)).status).toBe(404);
    await as('admin').put(`/api/admin/users/${IDS.E2}/unban`);
    expect([await visible(IDS.J3), await inSearch(IDS.J3), await inPublicList(IDS.J3)]).toEqual([true, true, true]);
  });

  it('hides a rejected employer’s jobs, and an approval brings them back', async () => {
    await as('admin').put(`/api/admin/employers/${IDS.E2}/verify`).send({ status: 'rejected', reason_code: 'docs_unclear' });
    expect(await inSearch(IDS.J3)).toBe(false);
    await as('admin').put(`/api/admin/employers/${IDS.E2}/verify`).send({ status: 'approved' });
    expect(await inSearch(IDS.J3)).toBe(true);
  });

  it('leaves them out of recommendations too', async () => {
    const ids = async () => (await as('otherWorker').get('/api/workers/jobs/recommended')).body.data.map((j: { id: string }) => j.id);
    await db.updateTable('worker_profiles').set({ city: 'Mumbai' }).where('user_id', '=', IDS.W2).execute();
    await db.deleteFrom('applications').where('worker_id', '=', IDS.W2).execute();
    expect(await ids()).toContain(IDS.J5);
    await as('admin').put(`/api/admin/users/${IDS.E2}/ban`);
    expect(await ids()).not.toContain(IDS.J5);
  });

  it('refuses to approve a job of such an employer with a clear code', async () => {
    await db.updateTable('employer_profiles').set({ verification_status: 'rejected' }).where('user_id', '=', IDS.E1).execute();
    const res = await as('admin').put(`/api/admin/jobs/${IDS.J2}/approve`);
    expect([res.status, res.body.code]).toEqual([409, 'EMPLOYER_NOT_IN_GOOD_STANDING']);
    expect((await jobRow(IDS.J2)).status).toBe('draft');
  });

  it('leaves such a job in the queue and reports it as blocked in a bulk approval', async () => {
    await as('admin').put(`/api/admin/users/${IDS.E1}/ban`);
    const res = await as('admin').post('/api/admin/queues/flagged_jobs/decisions').send({ decision: 'approve', ids: [IDS.J2] });
    expect(res.body.data).toEqual({ decided: [], skipped: [], blocked: [IDS.J2] });
    expect((await jobRow(IDS.J2)).status).toBe('draft');
  });
});

describe('why a job is held (A-04, E-14, E-15)', () => {
  const post = (description: string, title = 'Packing helper') =>
    as('employer').post('/api/employers/jobs').send({
      title, description, job_type: 'helper', employment_type: 'full-time', city: 'Pune', salary_min: 10000, salary_max: 12000, salary_type: 'monthly',
    });
  const trusted = () => db.updateTable('employer_profiles').set({ auto_approve_jobs: true }).where('user_id', '=', IDS.E1).execute();

  it('publishes a risky job from a trusted employer at once, with its codes and phrases kept for the admin', async () => {
    await trusted();
    const res = await post('Pay Rs 500 to get job. Send money first on UPI');
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'open', moderation_reasons: ['risky_phrase'] });
    const row = await db.selectFrom('jobs').select(['moderation_reasons', 'moderation_phrases']).where('id', '=', res.body.data.id).executeTakeFirstOrThrow();
    expect(row.moderation_phrases).toEqual(expect.arrayContaining(['send money', 'pay rs']));
  });

  it('publishes a clean job from an employer who is not yet trusted at once, marked new_employer', async () => {
    const waiting = await post('Pack parcels, 8 hours');
    expect(waiting.body.data).toMatchObject({ status: 'open', moderation_reasons: ['new_employer'] });
  });

  it('does not hold a clean job from a trusted employer', async () => {
    await trusted();
    expect((await post('Pack parcels, 8 hours')).body.data).toMatchObject({ status: 'open', moderation_reasons: [] });
  });

  it('keeps an edited live job live and marks the edit for the admin', async () => {
    await trusted();
    const live = (await post('Pack parcels, 8 hours')).body.data;
    const edit = await as('employer').put(`/api/employers/jobs/${live.id}`).send({ description: 'Pack parcels. Registration fee 300' });
    expect(edit.body.data).toMatchObject({ status: 'open', moderation_reasons: ['edited_after_approval', 'risky_phrase'] });
  });

  it('keeps a flagged job live, and its reasons follow an edit of the wording', async () => {
    const held = (await post('Security deposit 1000 needed')).body.data;
    expect(held.moderation_reasons).toEqual(['risky_phrase', 'new_employer']);
    const cleaned = await as('employer').put(`/api/employers/jobs/${held.id}`).send({ description: 'Pack parcels, 8 hours' });
    expect(cleaned.body.data).toMatchObject({ status: 'open', moderation_reasons: ['new_employer'] });
    const row = await db.selectFrom('jobs').select('moderation_phrases').where('id', '=', held.id).executeTakeFirstOrThrow();
    expect(row.moderation_phrases).toEqual([]);
    const risky = await as('employer').put(`/api/employers/jobs/${held.id}`).send({ description: 'Pay first, then join' });
    expect(risky.body.data).toMatchObject({ status: 'open', moderation_reasons: ['risky_phrase', 'new_employer'] });
  });

  it('shows the reasons in the jobs-to-check queue', async () => {
    await trusted();
    const held = (await post('Security deposit 1000 needed')).body.data;
    const queue = await as('admin').get('/api/admin/queues/flagged_jobs');
    expect(queue.body.data.find((j: { id: string }) => j.id === held.id)).toMatchObject({ moderation_reasons: ['risky_phrase'], moderation_phrases: ['security deposit'] });
  });
});

describe('the admin job list (A-02)', () => {
  it('can show one job by id, for the link from a report', async () => {
    const res = await as('admin').get(`/api/admin/jobs/all?id=${IDS.J3}`);
    expect(res.body.data.map((j: { id: string }) => j.id)).toEqual([IDS.J3]);
    expect(res.body.data[0]).toMatchObject({ status: 'open', moderation_reasons: [], rejection_reason: null });
  });
});

describe('the employer sees the reason of a rejection (A-05)', () => {
  it('lists rejection_reason, note and time on the employer’s own jobs', async () => {
    await reject(IDS.J2, { reason_code: 'duplicate', note: 'Same as Warehouse Helper' });
    const mine = await as('employer').get('/api/employers/jobs');
    expect(mine.body.data.find((j: { id: string }) => j.id === IDS.J2)).toMatchObject({ status: 'cancelled', rejection_reason: 'duplicate', rejection_note: 'Same as Warehouse Helper' });
  });
});

describe('only moderators take a job down', () => {
  it('refuses support on the single reject', async () => {
    const support = await asAdminRole('support');
    expect((await support.put(`/api/admin/jobs/${IDS.J1}/reject`).send({ reason_code: 'duplicate' })).status).toBe(403);
  });
});
