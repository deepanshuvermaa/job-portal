import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const unlock = (persona: 'employer' | 'otherEmployer' | 'worker', body: Record<string, unknown>) =>
  as(persona).post('/api/unlocks').send(body);
const balance = async (employerId: string) =>
  (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', employerId).executeTakeFirst())?.credits_remaining ?? 0;
const spends = (employerId: string) =>
  db.selectFrom('credit_ledger').selectAll().where('employer_id', '=', employerId).where('reason', '=', 'contact_unlock').execute();

describe('POST /api/unlocks', () => {
  it('spends one credit for an applicant, records the pair and tells the worker', async () => {
    const res = await unlock('employer', { worker_id: IDS.W1, application_id: IDS.APP1 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ already: false });
    expect(await balance(IDS.E1)).toBe(4);
    const [spend] = await spends(IDS.E1);
    expect(spend).toMatchObject({ delta: -1, ref_id: `${IDS.E1}:${IDS.W1}`, balance_after: 4 });
    const row = await db.selectFrom('contact_unlocks').selectAll().executeTakeFirstOrThrow();
    expect(row).toMatchObject({ employer_id: IDS.E1, worker_id: IDS.W1, application_id: IDS.APP1, credits_spent: 1 });
    const outbox = await db.selectFrom('notification_outbox').selectAll().where('user_id', '=', IDS.W1).execute();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ template: 'contact_unlocked', params: { employerName: 'Acme Logistics' } });
  });

  it('is idempotent: a repeat is free, returns the same id and does not notify again', async () => {
    const first = await unlock('employer', { worker_id: IDS.W1 });
    const again = await unlock('employer', { worker_id: IDS.W1 });
    expect(again.status).toBe(200);
    expect(again.body.data).toEqual({ unlock_id: first.body.data.unlock_id, already: true });
    expect(await balance(IDS.E1)).toBe(4);
    expect(await spends(IDS.E1)).toHaveLength(1);
    expect(await db.selectFrom('notification_outbox').selectAll().execute()).toHaveLength(1);
  });

  it('still returns an existing unlock when the employer has no credits left', async () => {
    await unlock('employer', { worker_id: IDS.W1 });
    await db.updateTable('credits').set({ credits_remaining: 0 }).where('employer_id', '=', IDS.E1).execute();
    const again = await unlock('employer', { worker_id: IDS.W1 });
    expect(again.status).toBe(200);
  });

  it('is idempotent under parallel requests on separate connections', async () => {
    const calls = await Promise.all(Array.from({ length: 8 }, () => unlock('employer', { worker_id: IDS.W1 })));
    expect(calls.map(c => c.status).sort()).toEqual([200, 200, 200, 200, 200, 200, 200, 201]);
    expect(new Set(calls.map(c => c.body.data.unlock_id)).size).toBe(1);
    expect(await balance(IDS.E1)).toBe(4);
    expect(await spends(IDS.E1)).toHaveLength(1);
    expect(await db.selectFrom('contact_unlocks').selectAll().execute()).toHaveLength(1);
  });

  it('returns 402 INSUFFICIENT_CREDITS and unlocks nothing when the balance is zero', async () => {
    await db.updateTable('credits').set({ credits_remaining: 0 }).where('employer_id', '=', IDS.E1).execute();
    const res = await unlock('employer', { worker_id: IDS.W1 });
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('INSUFFICIENT_CREDITS');
    expect(await db.selectFrom('contact_unlocks').selectAll().execute()).toHaveLength(0);
    expect(await db.selectFrom('notification_outbox').selectAll().execute()).toHaveLength(0);
  });

  it('refuses a worker the employer has no way to reach', async () => {
    // W2 is pending ID check and applied only to another employer's job.
    const res = await unlock('employer', { worker_id: IDS.W2 });
    expect(res.status).toBe(403);
    expect(await balance(IDS.E1)).toBe(5);
  });

  it('allows an approved, browsable worker who never applied', async () => {
    await db.deleteFrom('applications').where('worker_id', '=', IDS.W1).execute();
    const res = await unlock('employer', { worker_id: IDS.W1 });
    expect(res.status).toBe(201);
  });

  it('rejects an application that does not link the two people', async () => {
    const res = await unlock('employer', { worker_id: IDS.W1, application_id: IDS.APP2 });
    expect(res.status).toBe(400);
  });

  it('is employer only, and refuses banned and unknown workers', async () => {
    expect((await unlock('worker', { worker_id: IDS.W1 })).status).toBe(403);
    expect((await unlock('employer', { worker_id: IDS.BANNED })).status).toBe(404);
    expect((await unlock('employer', { worker_id: IDS.E2 })).status).toBe(404);
    expect((await unlock('employer', { worker_id: 'nobody' })).status).toBe(404);
  });

  it('allows 50 new unlocks per IST day and refuses the 51st with 429', async () => {
    await sql`
      insert into users (id, phone, role) select 'bulk-' || n, '8' || lpad(n::text, 9, '0'), 'worker' from generate_series(1, 51) n`.execute(db);
    await sql`
      insert into worker_profiles (user_id, full_name, verification_status) select 'bulk-' || n, 'Bulk ' || n, 'approved' from generate_series(1, 51) n`.execute(db);
    await sql`
      insert into contact_unlocks (employer_id, worker_id)
      select ${IDS.E1}, 'bulk-' || n from generate_series(1, 49) n`.execute(db);
    expect((await unlock('employer', { worker_id: 'bulk-50' })).status).toBe(201);
    const refused = await unlock('employer', { worker_id: 'bulk-51' });
    expect(refused.status).toBe(429);
    expect(refused.body.code).toBe('RATE_LIMITED');
    expect(await balance(IDS.E1)).toBe(4);
    // Yesterday's unlocks do not count: move them back a day and the 51st goes through.
    await sql`update contact_unlocks set created_at = now() - interval '1 day' where worker_id <> 'bulk-50'`.execute(db);
    expect((await unlock('employer', { worker_id: 'bulk-51' })).status).toBe(201);
  });

  it('does not let parallel requests slip past the daily limit', async () => {
    await sql`
      insert into users (id, phone, role) select 'bulk-' || n, '8' || lpad(n::text, 9, '0'), 'worker' from generate_series(1, 53) n`.execute(db);
    await sql`
      insert into worker_profiles (user_id, full_name, verification_status) select 'bulk-' || n, 'Bulk ' || n, 'approved' from generate_series(1, 53) n`.execute(db);
    await sql`update credits set credits_remaining = 100 where employer_id = ${IDS.E1}`.execute(db);
    await sql`insert into contact_unlocks (employer_id, worker_id) select ${IDS.E1}, 'bulk-' || n from generate_series(1, 48) n`.execute(db);
    const calls = await Promise.all([49, 50, 51, 52, 53].map(n => unlock('employer', { worker_id: `bulk-${n}` })));
    expect(calls.map(c => c.status).sort()).toEqual([201, 201, 429, 429, 429]);
  });
});

describe('GET /api/unlocks', () => {
  it('lists only the caller\'s unlocked worker ids', async () => {
    await unlock('employer', { worker_id: IDS.W1 });
    expect((await as('employer').get('/api/unlocks')).body.data).toEqual({ worker_ids: [IDS.W1] });
    expect((await as('otherEmployer').get('/api/unlocks')).body.data).toEqual({ worker_ids: [] });
  });
});

describe('GET /api/unlocks/:worker_id', () => {
  it('returns the phone and a WhatsApp link only after an unlock', async () => {
    const locked = await as('employer').get(`/api/unlocks/${IDS.W1}`);
    expect(locked.status).toBe(403);
    expect(JSON.stringify(locked.body)).not.toContain('9000000001');
    await unlock('employer', { worker_id: IDS.W1 });
    const res = await as('employer').get(`/api/unlocks/${IDS.W1}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ phone: '9000000001', whatsapp_url: 'https://wa.me/919000000001' });
  });

  it('does not share one employer\'s unlock with another', async () => {
    await unlock('employer', { worker_id: IDS.W1 });
    expect((await as('otherEmployer').get(`/api/unlocks/${IDS.W1}`)).status).toBe(403);
  });

  it('honours an approved legacy connection', async () => {
    await db.updateTable('connections').set({ status: 'approved' }).where('id', '=', IDS.C1).execute();
    expect((await as('employer').get(`/api/unlocks/${IDS.W1}`)).status).toBe(200);
  });
});

describe('A16: the public worker profile', () => {
  it('shows the phone once the contact is unlocked, and not before', async () => {
    // The seeded interview already unlocks W1; remove it so only the paid unlock is under test.
    await db.deleteFrom('scheduled_interviews').execute();
    const before = await as('employer').get(`/api/public/workers/${IDS.W1}`);
    expect(before.body.data).toMatchObject({ contact_unlocked: false, phone: null });
    await unlock('employer', { worker_id: IDS.W1 });
    const after = await as('employer').get(`/api/public/workers/${IDS.W1}`);
    expect(after.body.data).toMatchObject({ contact_unlocked: true, phone: '9000000001' });
    const other = await as('otherEmployer').get(`/api/public/workers/${IDS.W1}`);
    expect(other.status).toBe(403);
  });

  it('opens the full profile to an employer who unlocked a browsable worker who never applied to them', async () => {
    await db.deleteFrom('scheduled_interviews').execute();
    await db.deleteFrom('applications').where('worker_id', '=', IDS.W1).execute();
    await db.updateTable('connections').set({ status: 'rejected' }).where('worker_id', '=', IDS.W1).execute();
    await db.updateTable('worker_profiles').set({ verification_status: 'approved' }).where('user_id', '=', IDS.W1).execute();
    expect((await as('employer').get(`/api/public/workers/${IDS.W1}`)).status).toBe(403);
    expect((await unlock('employer', { worker_id: IDS.W1 })).status).toBe(201);
    const profile = await as('employer').get(`/api/public/workers/${IDS.W1}`);
    expect(profile.status).toBe(200);
    expect(profile.body.data).toMatchObject({ contact_unlocked: true, phone: '9000000001' });
  });
});
