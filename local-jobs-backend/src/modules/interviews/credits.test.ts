import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { hoursFromNow } from '../../../test/helpers/hire-loop';

useSeededDatabase();

const balance = async () =>
  (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', IDS.E1).executeTakeFirstOrThrow()).credits_remaining;
const schedule = (applicationId: string) =>
  as('employer')
    .post('/api/interviews/schedule')
    .send({ application_id: applicationId, interview_type: 'call', scheduled_at: hoursFromNow(30).toISOString(), location: 'Shop 4' });
const status = async (id: string) =>
  (await db.selectFrom('applications').select('status').where('id', '=', id).executeTakeFirstOrThrow()).status;

describe('one credit covers one worker', () => {
  it('charges a credit for an interview with a worker the employer has not unlocked', async () => {
    const before = await balance();
    expect((await schedule(IDS.APP1)).status).toBe(201);
    expect(await balance()).toBe(before - 1);
  });

  it('books for free after a paid unlock, and cancelling that interview refunds nothing', async () => {
    expect((await as('employer').post('/api/unlocks').send({ worker_id: IDS.W1, application_id: IDS.APP1 })).status).toBe(201);
    const afterUnlock = await balance();
    const res = await schedule(IDS.APP1);
    expect(res.status).toBe(201);
    expect(await balance()).toBe(afterUnlock);
    expect((await as('employer').put(`/api/interviews/${res.body.data.id}/status`).send({ status: 'cancelled' })).status).toBe(200);
    expect(await balance()).toBe(afterUnlock);
  });
});

describe('booking unlocks the contact for good (A21, E-01)', () => {
  const unlocked = () =>
    db.selectFrom('contact_unlocks').select('application_id').where('employer_id', '=', IDS.E1).where('worker_id', '=', IDS.W1).execute();
  const cancel = (id: string) => as('employer').put(`/api/interviews/${id}/status`).send({ status: 'cancelled' });
  const noShow = (id: string) => as('employer').post(`/api/interviews/${id}/no-show`);
  /** Moves a booked interview into the no-show window: three hours ago. */
  const startedHoursAgo = (id: string) => sql`update scheduled_interviews set scheduled_at = now() - interval '3 hours' where id = ${id}`.execute(db);

  it('records the unlock with the application, and the worker’s phone stays shared after a cancel', async () => {
    const res = await schedule(IDS.APP1);
    expect(await unlocked()).toEqual([{ application_id: IDS.APP1 }]);
    expect((await cancel(res.body.data.id)).status).toBe(200);
    expect(await unlocked()).toHaveLength(1);
    const contact = await as('employer').get(`/api/unlocks/${IDS.W1}`);
    expect(contact.status).toBe(200);
    expect(contact.body.data.phone).toMatch(/^\d{10}$/);
  });

  it('cancelling refunds nothing, and booking that worker again is free', async () => {
    const before = await balance();
    const first = await schedule(IDS.APP1);
    expect((await cancel(first.body.data.id)).status).toBe(200);
    expect(await balance()).toBe(before - 1);
    expect((await schedule(IDS.APP1)).status).toBe(201);
    expect(await balance()).toBe(before - 1);
  });

  it('refuses the booking with 402 when the contact is not unlocked and there are no credits', async () => {
    const booked = () => db.selectFrom('scheduled_interviews').select('id').where('application_id', '=', IDS.APP1).execute();
    const before = (await booked()).length;
    await db.updateTable('credits').set({ credits_remaining: 0 }).where('employer_id', '=', IDS.E1).execute();
    const res = await schedule(IDS.APP1);
    expect([res.status, res.body.code]).toEqual([402, 'INSUFFICIENT_CREDITS']);
    expect(await unlocked()).toEqual([]);
    expect(await booked()).toHaveLength(before);
  });

  it('a no-show gives the unlock credit back once per worker, not once per booking', async () => {
    const before = await balance();
    const first = await schedule(IDS.APP1);
    await startedHoursAgo(first.body.data.id);
    expect((await noShow(first.body.data.id)).body.data).toEqual({ refunded: true, refund_skipped: null });
    expect(await balance()).toBe(before);
    const second = await schedule(IDS.APP1);
    expect(await balance()).toBe(before);
    await startedHoursAgo(second.body.data.id);
    const again = await noShow(second.body.data.id);
    expect([again.status, again.body.data]).toEqual([200, { refunded: false, refund_skipped: 'already_refunded' }]);
    expect(await balance()).toBe(before);
  });
});

describe('booking and hiring move the application along', () => {
  it('shortlists a fresh application when an interview is booked', async () => {
    await db.insertInto('applications').values({ id: 'app-w2-j1', job_id: IDS.J1, worker_id: IDS.W2, status: 'pending' }).execute();
    expect((await schedule('app-w2-j1')).status).toBe(201);
    expect(await status('app-w2-j1')).toBe('shortlisted');
  });

  it('closes the open interview once both sides confirm the hire', async () => {
    const booked = await schedule(IDS.APP1);
    expect((await as('employer').post(`/api/applications/${IDS.APP1}/confirm-hire`)).status).toBe(200);
    const open = await db.selectFrom('scheduled_interviews').select('status').where('id', '=', booked.body.data.id).executeTakeFirstOrThrow();
    expect(open.status).toBe('scheduled');
    expect((await as('worker').post(`/api/applications/${IDS.APP1}/confirm-hire`)).status).toBe(200);
    const done = await db.selectFrom('scheduled_interviews').select('status').where('id', '=', booked.body.data.id).executeTakeFirstOrThrow();
    expect(done.status).toBe('completed');
  });
});
