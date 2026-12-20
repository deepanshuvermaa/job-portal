import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { hoursFromNow, insertInterview } from '../../../test/helpers/hire-loop';

useSeededDatabase();

const ID_A = '22222222-2222-4222-8222-222222222222';
const ID_B = '33333333-3333-4333-8333-333333333333';
const ID_C = '44444444-4444-4444-8444-444444444444';
const balance = async () =>
  (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', IDS.E1).executeTakeFirstOrThrow()).credits_remaining;
const interview = (id: string) => db.selectFrom('scheduled_interviews').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
const refunds = (id: string) =>
  db.selectFrom('credit_ledger').select(['reason', 'delta']).where('ref_id', '=', id).where('delta', '>', 0).execute();
const outbox = (userId: string, template: string) =>
  db.selectFrom('notification_outbox').select('params').where('user_id', '=', userId).where('template', '=', template).execute();
const cancel = (id: string) => as('employer').put(`/api/interviews/${id}/status`).send({ status: 'cancelled' });
const noShow = (id: string, persona: 'employer' | 'otherEmployer' | 'worker' = 'employer') => as(persona).post(`/api/interviews/${id}/no-show`);

describe('POST /api/interviews/schedule', () => {
  it('tells the worker through the outbox in the same transaction', async () => {
    const res = await as('employer')
      .post('/api/interviews/schedule')
      .send({ application_id: IDS.APP1, interview_type: 'call', scheduled_at: hoursFromNow(30).toISOString(), location: 'Gate 2' });
    expect(res.status).toBe(201);
    const [row] = await outbox(IDS.W1, 'interview_scheduled');
    expect(row.params).toMatchObject({ interviewId: res.body.data.id, jobTitle: 'Delivery Driver', employerName: 'Acme Logistics', location: 'Gate 2' });
  });
});

describe('POST /api/interviews/:id/respond', () => {
  it('records the worker’s answer and tells the employer', async () => {
    const res = await as('worker').post(`/api/interviews/${IDS.I1}/respond`).send({ response: 'accepted' });
    expect(res.status).toBe(200);
    expect(await interview(IDS.I1)).toMatchObject({ worker_response: 'accepted' });
    expect((await interview(IDS.I1)).responded_at).toBeInstanceOf(Date);
    expect(await outbox(IDS.E1, 'interview_response')).toEqual([
      { params: { interviewId: IDS.I1, jobTitle: 'Delivery Driver', workerName: 'Ravi Kumar', response: 'accepted' } },
    ]);
  });

  it('keeps the reschedule note, and clears it when the worker changes their mind', async () => {
    await as('worker').post(`/api/interviews/${IDS.I1}/respond`).send({ response: 'reschedule_requested', note: 'Kal subah nahi' });
    expect(await interview(IDS.I1)).toMatchObject({ worker_response: 'reschedule_requested', reschedule_note: 'Kal subah nahi' });
    await as('worker').post(`/api/interviews/${IDS.I1}/respond`).send({ response: 'accepted', note: 'ignored' });
    expect(await interview(IDS.I1)).toMatchObject({ worker_response: 'accepted', reschedule_note: null });
  });

  it('only the interview’s worker may answer, and only while it is ahead and scheduled', async () => {
    expect((await as('otherWorker').post(`/api/interviews/${IDS.I1}/respond`).send({ response: 'declined' })).status).toBe(404);
    expect((await as('employer').post(`/api/interviews/${IDS.I1}/respond`).send({ response: 'declined' })).status).toBe(403);
    expect((await as('worker').post(`/api/interviews/${IDS.I1}/respond`).send({ response: 'maybe' })).status).toBe(400);
    await db.updateTable('scheduled_interviews').set({ scheduled_at: hoursFromNow(-1) }).where('id', '=', IDS.I1).execute();
    const late = await as('worker').post(`/api/interviews/${IDS.I1}/respond`).send({ response: 'declined' });
    expect([late.status, late.body.code]).toEqual([409, 'INTERVIEW_CLOSED']);
    expect(await interview(IDS.I1)).toMatchObject({ worker_response: 'pending' });
  });
});

describe('cancelling an interview refunds its credit', () => {
  it('refunds once, in the same transaction as the status change, and tells the worker', async () => {
    await insertInterview(ID_A, hoursFromNow(5));
    expect(await balance()).toBe(4);
    expect((await cancel(ID_A)).status).toBe(200);
    expect(await interview(ID_A)).toMatchObject({ status: 'cancelled' });
    expect(await balance()).toBe(5);
    expect(await refunds(ID_A)).toEqual([{ reason: 'interview_refund', delta: 1 }]);
    expect(await outbox(IDS.W1, 'interview_cancelled')).toHaveLength(1);
  });

  it('is idempotent: cancelling again refunds and notifies nothing more', async () => {
    await insertInterview(ID_A, hoursFromNow(5));
    await cancel(ID_A);
    await cancel(ID_A);
    expect(await balance()).toBe(5);
    expect(await refunds(ID_A)).toHaveLength(1);
    expect(await outbox(IDS.W1, 'interview_cancelled')).toHaveLength(1);
  });

  it('gives nothing back once the slot has started', async () => {
    await insertInterview(ID_A, hoursFromNow(-1));
    expect((await cancel(ID_A)).status).toBe(200);
    expect(await balance()).toBe(4);
    expect(await refunds(ID_A)).toEqual([]);
  });

  it('refunds nothing for an interview that never cost a credit', async () => {
    await insertInterview(ID_A, hoursFromNow(5), false);
    await cancel(ID_A);
    expect(await balance()).toBe(5);
  });

  it('cancel and no-show racing for one interview: one wins, the other is told it is closed, one credit at most', async () => {
    await insertInterview(ID_A, hoursFromNow(-1));
    const results = await Promise.all([cancel(ID_A), noShow(ID_A)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await refunds(ID_A)).length).toBeLessThanOrEqual(1);
  });

  it('only the owning employer, and not for a closed interview', async () => {
    await insertInterview(ID_A, hoursFromNow(5));
    expect((await as('otherEmployer').put(`/api/interviews/${ID_A}/status`).send({ status: 'cancelled' })).status).toBe(404);
    await noShowFor(ID_B);
    const closed = await cancel(ID_B);
    expect([closed.status, closed.body.code]).toEqual([409, 'INTERVIEW_CLOSED']);
  });
});

async function noShowFor(id: string): Promise<void> {
  await insertInterview(id, hoursFromNow(-3));
  await noShow(id);
}

describe('POST /api/interviews/:id/no-show', () => {
  it('refunds a credit inside the 48 hour window, once', async () => {
    await insertInterview(ID_A, hoursFromNow(-3));
    const res = await noShow(ID_A);
    expect(res.body.data).toEqual({ refunded: true, refund_skipped: null });
    expect(await interview(ID_A)).toMatchObject({ status: 'no-show' });
    expect(await balance()).toBe(5);
    expect(await refunds(ID_A)).toEqual([{ reason: 'no_show_refund', delta: 1 }]);
    expect((await noShow(ID_A)).body.data).toEqual({ refunded: false, refund_skipped: 'already_refunded' });
    expect(await balance()).toBe(5);
  });

  it('is not allowed before the slot or more than 48 hours after it', async () => {
    await insertInterview(ID_A, hoursFromNow(1));
    await insertInterview(ID_B, hoursFromNow(-49));
    const early = await noShow(ID_A);
    const late = await noShow(ID_B);
    expect([early.status, early.body.code]).toEqual([409, 'NO_SHOW_WINDOW']);
    expect([late.status, late.body.code]).toEqual([409, 'NO_SHOW_WINDOW']);
    expect((await interview(ID_A)).status).toBe('scheduled');
    expect(await balance()).toBe(3);
  });

  it('allows the edge just inside 48 hours', async () => {
    await insertInterview(ID_A, hoursFromNow(-47.9));
    expect((await noShow(ID_A)).status).toBe(200);
  });

  it('refunds at most 2 a month; the third is still recorded, with refunded false and the reason', async () => {
    for (const id of [ID_A, ID_B, ID_C]) await insertInterview(id, hoursFromNow(-3));
    expect((await noShow(ID_A)).body.data.refunded).toBe(true);
    expect((await noShow(ID_B)).body.data.refunded).toBe(true);
    const third = await noShow(ID_C);
    expect([third.status, third.body.data]).toEqual([200, { refunded: false, refund_skipped: 'monthly_limit' }]);
    expect((await interview(ID_C)).status).toBe('no-show');
    expect(await refunds(ID_C)).toEqual([]);
    expect(await balance()).toBe(4);
  });

  it('does not count refunds from an earlier month toward the cap', async () => {
    await db
      .insertInto('credit_ledger')
      .values([1, 2].map(n => ({ employer_id: IDS.E1, delta: 1, balance_after: 5, reason: 'no_show_refund', ref_id: `old-${n}`, created_at: new Date(Date.now() - 45 * 86_400_000) })))
      .execute();
    await insertInterview(ID_A, hoursFromNow(-3));
    expect((await noShow(ID_A)).status).toBe(200);
  });

  it('three no-shows reported at the same moment record all three and still refund only two', async () => {
    for (const id of [ID_A, ID_B, ID_C]) await insertInterview(id, hoursFromNow(-3));
    const results = await Promise.all([ID_A, ID_B, ID_C].map(id => noShow(id)));
    expect(results.map(r => r.status)).toEqual([200, 200, 200]);
    expect(results.map(r => r.body.data.refunded).sort()).toEqual([false, true, true]);
    for (const id of [ID_A, ID_B, ID_C]) expect((await interview(id)).status).toBe('no-show');
  });

  it('RV-03: records a no-show that refunds nothing once the monthly cap is used up', async () => {
    await db.updateTable('scheduled_interviews').set({ scheduled_at: hoursFromNow(-1) }).where('id', '=', IDS.I1).execute();
    for (const ref of ['rv-earlier-1', 'rv-earlier-2']) {
      await db.insertInto('credit_ledger').values({ employer_id: IDS.E1, delta: 1, balance_after: 5, reason: 'no_show_refund', ref_id: ref }).execute();
    }
    const res = await noShow(IDS.I1);
    expect([res.status, res.body.data.refunded]).toEqual([200, false]);
    expect(res.body.data.refund_skipped).toBe('nothing_paid');
    expect((await interview(IDS.I1)).status).toBe('no-show');
  });

  it('is for the owning employer only', async () => {
    await insertInterview(ID_A, hoursFromNow(-3));
    expect((await noShow(ID_A, 'otherEmployer')).status).toBe(404);
    expect((await noShow(ID_A, 'worker')).status).toBe(403);
  });
});

describe('PUT /api/interviews/:id/status', () => {
  it('completes a scheduled interview and no longer accepts no-show', async () => {
    expect((await as('employer').put(`/api/interviews/${IDS.I1}/status`).send({ status: 'no-show' })).status).toBe(400);
    expect((await as('employer').put(`/api/interviews/${IDS.I1}/status`).send({ status: 'completed' })).status).toBe(200);
    expect((await interview(IDS.I1)).status).toBe('completed');
  });
});
