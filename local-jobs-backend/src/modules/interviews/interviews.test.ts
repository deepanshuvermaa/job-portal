import { sql } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const schedule = () =>
  as('employer')
    .post('/api/interviews/schedule')
    .send({ application_id: IDS.APP1, interview_type: 'call', scheduled_at: new Date(Date.now() + 86400000).toISOString() });
const balance = async () =>
  (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', IDS.E1).executeTakeFirstOrThrow()).credits_remaining;

afterEach(async () => {
  await sql`drop trigger if exists test_fail_interview on scheduled_interviews`.execute(db);
});

describe('POST /api/interviews/schedule', () => {
  it('spends exactly one credit, as the unlock of the worker’s contact (A21)', async () => {
    const res = await schedule();
    expect(res.status).toBe(201);
    expect(await balance()).toBe(4);
    const ledger = await db.selectFrom('credit_ledger').select(['reason', 'ref_id', 'delta']).where('employer_id', '=', IDS.E1).execute();
    expect(ledger).toContainEqual({ reason: 'contact_unlock', ref_id: `${IDS.E1}:${IDS.W1}`, delta: -1 });
    expect(ledger.filter(l => l.reason === 'interview_spend')).toEqual([]);
  });

  it('refuses a time more than 90 days ahead (E-20) and charges nothing', async () => {
    const book = (days: number) =>
      as('employer')
        .post('/api/interviews/schedule')
        .send({ application_id: IDS.APP1, interview_type: 'call', scheduled_at: new Date(Date.now() + days * 86400000).toISOString() });
    const tooFar = await book(91);
    expect([tooFar.status, tooFar.body.code]).toEqual([400, 'VALIDATION_ERROR']);
    expect(JSON.stringify(tooFar.body.errors)).toContain('within the next 90 days');
    expect(await balance()).toBe(5);
    expect((await book(89)).status).toBe(201);
  });

  it('returns 402 INSUFFICIENT_CREDITS when the balance is empty', async () => {
    await db.updateTable('credits').set({ credits_remaining: 0 }).where('employer_id', '=', IDS.E1).execute();
    const res = await schedule();
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('INSUFFICIENT_CREDITS');
  });

  it('keeps the credit when the interview insert fails', async () => {
    await sql`create or replace function test_fail_insert() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$`.execute(db);
    await sql`create trigger test_fail_interview before insert on scheduled_interviews for each row execute function test_fail_insert()`.execute(db);
    const res = await schedule();
    expect(res.status).toBe(500);
    expect(res.body.error).not.toContain('boom');
    expect(await balance()).toBe(5);
  });

  it('refuses a past time and an application on another employer’s job', async () => {
    const past = await as('employer')
      .post('/api/interviews/schedule')
      .send({ application_id: IDS.APP1, interview_type: 'call', scheduled_at: '2020-01-01T10:00:00Z' });
    expect(past.status).toBe(400);
    const foreign = await as('employer')
      .post('/api/interviews/schedule')
      .send({ application_id: IDS.APP2, interview_type: 'call', scheduled_at: new Date(Date.now() + 86400000).toISOString() });
    expect(foreign.status).toBe(403);
    expect(await balance()).toBe(5);
  });
});

describe('GET /api/interviews/:id', () => {
  it('shares both phones while the interview is scheduled', async () => {
    const res = await as('worker').get(`/api/interviews/${IDS.I1}`);
    expect(res.body.data.employer.contact).toEqual({ phone: '9000000011' });
    expect(res.body.data.worker.contact).toEqual({ phone: '9000000001' });
  });

  it('hides phones once the interview is cancelled', async () => {
    await as('employer').put(`/api/interviews/${IDS.I1}/status`).send({ status: 'cancelled' });
    const res = await as('worker').get(`/api/interviews/${IDS.I1}`);
    expect(res.body.data.employer.contact).toBeNull();
    expect(res.body.data.worker.contact).toBeNull();
  });
});
