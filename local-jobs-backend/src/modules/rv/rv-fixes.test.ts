/** Wave 3 review findings RV-01, RV-02 and RV-04: the failing tests of the review, plus the new rules around them. */
import { describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, PHONES } from '../../../test/helpers/fixtures';
import { hoursFromNow } from '../../../test/helpers/hire-loop';
import { firebaseToken } from '../../../test/helpers/mocks';
import { restoreAccount } from '../account/repository';

useSeededDatabase();

const setPayments = (on: boolean) => db.updateTable('billing_settings').set({ employer_payments_enabled: on }).execute();
const setE2Verification = (status: string) =>
  db.updateTable('employer_profiles').set({ verification_status: status }).where('user_id', '=', IDS.E2).execute();
const appStatus = async (id: string) => (await db.selectFrom('applications').select('status').where('id', '=', id).executeTakeFirstOrThrow()).status;
const book = (persona: 'employer' | 'otherEmployer', applicationId: string) =>
  as(persona).post('/api/interviews/schedule').send({ application_id: applicationId, interview_type: 'call', scheduled_at: hoursFromNow(24).toISOString() });
const unlock = (persona: 'employer' | 'otherEmployer', workerId: string) => as(persona).post('/api/unlocks').send({ worker_id: workerId });
const phoneOf = async (persona: 'employer' | 'otherEmployer', workerId: string) =>
  (await as(persona).get(`/api/unlocks/${workerId}`)).body.data?.phone ?? null;
const userRow = (id: string) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
const signIn = (phone: string) => anonymous().post('/api/firebase-auth/verify').send({ firebaseToken: firebaseToken('any-uid', phone) });

describe('RV-01: a withdrawn, rejected or closed application opens nothing', () => {
  it('refuses to book an interview on a withdrawn application and shares no phone', async () => {
    await setPayments(false);
    await as('otherWorker').delete(`/api/workers/applications/${IDS.APP2}`);
    expect(await appStatus(IDS.APP2)).toBe('withdrawn');
    const booked = await book('otherEmployer', IDS.APP2);
    expect([booked.status, booked.body.code]).toEqual([409, 'APPLICATION_WITHDRAWN']);
    expect(await phoneOf('otherEmployer', IDS.W2)).toBeNull();
  });

  it('does not let a withdrawn application make a not-yet-verified worker unlockable', async () => {
    await setPayments(false);
    await as('otherWorker').delete(`/api/workers/applications/${IDS.APP2}`);
    const unlocked = await unlock('otherEmployer', IDS.W2);
    expect(unlocked.status).toBe(403);
    expect(await phoneOf('otherEmployer', IDS.W2)).toBeNull();
  });

  it('refuses an interview on a rejected or closed application with NOT_HIREABLE', async () => {
    await db.updateTable('applications').set({ status: 'rejected', closed_reason: 'job_filled' }).where('id', '=', IDS.APP1).execute();
    const res = await book('employer', IDS.APP1);
    expect([res.status, res.body.code]).toEqual([409, 'NOT_HIREABLE']);
    expect(await db.selectFrom('scheduled_interviews').select('id').where('application_id', '=', IDS.APP1).execute()).toEqual([]);
  });

  it('does not let a rejected application link an unverified worker either', async () => {
    await db.updateTable('applications').set({ status: 'rejected' }).where('id', '=', IDS.APP2).execute();
    expect((await unlock('otherEmployer', IDS.W2)).status).toBe(403);
  });

  it('keeps access for a pair that was already unlocked (A21)', async () => {
    await setPayments(false);
    expect((await unlock('otherEmployer', IDS.W2)).status).toBe(201);
    await as('otherWorker').delete(`/api/workers/applications/${IDS.APP2}`);
    expect(await phoneOf('otherEmployer', IDS.W2)).toBe(PHONES.W2);
    expect((await unlock('otherEmployer', IDS.W2)).body.data.already).toBe(true);
  });

  it('does not let an employer status change overwrite a withdrawn application', async () => {
    await as('worker').delete(`/api/workers/applications/${IDS.APP1}`);
    const res = await as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status: 'shortlisted' });
    expect([res.status, res.body.code]).toEqual([409, 'APPLICATION_WITHDRAWN']);
    expect(await appStatus(IDS.APP1)).toBe('withdrawn');
  });
});

describe('RV-02: unlocks while employers do not pay', () => {
  const approvedWorker = async (n: number) => {
    const id = `rv-worker-${n}`;
    await db.insertInto('users').values({ id, phone: `91000000${String(n).padStart(2, '0')}`, role: 'worker' }).execute();
    await db.insertInto('worker_profiles').values({ user_id: id, full_name: `Worker ${n}`, city: 'Pune', verification_status: 'approved', skills: [] }).execute();
    return id;
  };

  it('lets an unverified employer unlock a worker who applied to their job', async () => {
    await setPayments(false);
    await setE2Verification('pending');
    expect((await unlock('otherEmployer', IDS.W2)).status).toBe(201);
    expect(await phoneOf('otherEmployer', IDS.W2)).toBe(PHONES.W2);
    const row = await db.selectFrom('contact_unlocks').selectAll().where('worker_id', '=', IDS.W2).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ application_id: IDS.APP2, paid: false, credits_spent: 0 });
  });

  it('refuses an unverified employer a worker who has not applied, with VERIFICATION_REQUIRED', async () => {
    await setPayments(false);
    await setE2Verification('pending');
    const links = await db.selectFrom('applications as a').innerJoin('jobs as j', 'j.id', 'a.job_id').select('a.id').where('a.worker_id', '=', IDS.W1).where('j.employer_id', '=', IDS.E2).execute();
    expect(links).toEqual([]);
    const res = await unlock('otherEmployer', IDS.W1);
    expect([res.status, res.body.code]).toEqual([403, 'VERIFICATION_REQUIRED']);
    expect(res.body.error).toContain('verified');
    expect(await phoneOf('otherEmployer', IDS.W1)).toBeNull();
  });

  it('lets a verified employer unlock an approved worker who has not applied', async () => {
    await setPayments(false);
    await setE2Verification('approved');
    expect((await unlock('otherEmployer', IDS.W1)).status).toBe(201);
    expect(await phoneOf('otherEmployer', IDS.W1)).toBe(PHONES.W1);
  });

  it('allows 10 unlinked unlocks an IST day, then answers RATE_LIMITED; linked unlocks are not counted', async () => {
    await setPayments(false);
    await setE2Verification('approved');
    for (let n = 10; n < 20; n++) expect((await unlock('otherEmployer', await approvedWorker(n))).status).toBe(201);
    const eleventh = await unlock('otherEmployer', await approvedWorker(20));
    expect([eleventh.status, eleventh.body.code]).toEqual([429, 'RATE_LIMITED']);
    expect((await unlock('otherEmployer', IDS.W2)).status).toBe(201);
  });

  it('keeps paid mode as it was: an unverified employer buys an unlinked contact with a credit', async () => {
    await setPayments(true);
    await setE2Verification('pending');
    expect((await unlock('otherEmployer', IDS.W1)).status).toBe(201);
    expect(await db.selectFrom('contact_unlocks').select('paid').where('worker_id', '=', IDS.W1).executeTakeFirstOrThrow()).toEqual({ paid: true });
  });

  it('enforces the rules for interview booking too: an interview is always linked by its application', async () => {
    await setPayments(false);
    await setE2Verification('pending');
    expect((await book('otherEmployer', IDS.APP2)).status).toBe(201);
    expect(await phoneOf('otherEmployer', IDS.W2)).toBe(PHONES.W2);
  });

  it('refuses the SQL function directly for an unverified employer and an unlinked worker', async () => {
    await setPayments(false);
    await setE2Verification('pending');
    const { sql } = await import('kysely');
    const err = await sql`select * from unlock_contact(${IDS.E2}, ${IDS.W1}, null)`.execute(db).catch(e => e);
    expect(String(err.message ?? err)).toContain('VERIFICATION_REQUIRED');
  });
});

describe('RV-04: an account in its deletion grace period', () => {
  it('can still be banned by an admin, and the ban survives the next sign-in', async () => {
    expect((await as('otherWorker').post('/api/account/delete-request')).status).toBeLessThan(300);
    const ban = await as('admin').put(`/api/admin/users/${IDS.W2}/ban`).send({ reason: 'fraud reports' });
    expect(ban.status).toBe(200);
    const login = await signIn(PHONES.W2);
    expect([login.status, login.body.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);
    expect(await userRow(IDS.W2)).toMatchObject({ is_active: false });
    expect((await userRow(IDS.W2)).banned_at).not.toBeNull();
    expect((await userRow(IDS.W2)).deleted_at).not.toBeNull();
  });

  it('an unban in the grace period keeps the account deleted, and signing in then restores it', async () => {
    await as('otherWorker').post('/api/account/delete-request');
    await as('admin').put(`/api/admin/users/${IDS.W2}/ban`).send({});
    expect((await as('admin').put(`/api/admin/users/${IDS.W2}/unban`).send({})).status).toBe(200);
    expect(await userRow(IDS.W2)).toMatchObject({ is_active: false, banned_at: null });
    const login = await signIn(PHONES.W2);
    expect([login.status, login.body.data.accountRestored]).toEqual([200, true]);
    expect(await userRow(IDS.W2)).toMatchObject({ is_active: true, deleted_at: null });
  });

  it('restoreAccount never reactivates a banned account', async () => {
    const at = new Date();
    await db.updateTable('users').set({ deleted_at: at, deleted_by: 'self', is_active: false, banned_at: at }).where('id', '=', IDS.W2).execute();
    await restoreAccount(IDS.W2, at, db);
    expect(await userRow(IDS.W2)).toMatchObject({ is_active: false, deleted_at: null });
  });

  it('can be removed by an admin; the removal is final and sign-in answers ACCOUNT_DELETED', async () => {
    await as('otherWorker').post('/api/account/delete-request');
    const before = await userRow(IDS.W2);
    const res = await as('admin').delete(`/api/admin/users/${IDS.W2}`).send({ confirm: IDS.W2, reason: 'fraud' });
    expect(res.status).toBe(200);
    const after = await userRow(IDS.W2);
    expect(after.deleted_by).toBe('admin');
    expect(after.deletion_requested_at).toEqual(before.deletion_requested_at);
    const login = await signIn(PHONES.W2);
    expect([login.status, login.body.code]).toEqual([403, 'ACCOUNT_DELETED']);
  });

  it('is still out of reach once anonymised', async () => {
    const at = new Date();
    await db.updateTable('users').set({ deleted_at: at, deleted_by: 'self', is_active: false, anonymised_at: at }).where('id', '=', IDS.W2).execute();
    expect((await as('admin').put(`/api/admin/users/${IDS.W2}/ban`).send({})).status).toBe(404);
  });

  it('an ordinary ban and unban still toggle is_active and banned_at', async () => {
    await as('admin').put(`/api/admin/users/${IDS.W2}/ban`).send({});
    expect(await userRow(IDS.W2)).toMatchObject({ is_active: false });
    expect((await userRow(IDS.W2)).banned_at).not.toBeNull();
    await as('admin').put(`/api/admin/users/${IDS.W2}/unban`).send({});
    expect(await userRow(IDS.W2)).toMatchObject({ is_active: true, banned_at: null });
  });
});

describe('QE-04 / E-08: one scheduled interview per application', () => {
  /** The seeded interview I1 belongs to no application; attach it to APP1 to test against it. */
  const onApp1 = () => db.updateTable('scheduled_interviews').set({ application_id: IDS.APP1 }).where('id', '=', IDS.I1).execute();
  const openFor = (applicationId: string) =>
    db.selectFrom('scheduled_interviews').select('id').where('application_id', '=', applicationId).where('status', '=', 'scheduled').execute();

  it('refuses a second booking for the same application, charges nothing for it and notifies nobody', async () => {
    await setPayments(false);
    const first = await book('otherEmployer', IDS.APP2);
    expect(first.status).toBe(201);
    const outboxBefore = await db.selectFrom('notification_outbox').select('id').execute();
    const second = await book('otherEmployer', IDS.APP2);
    expect([second.status, second.body.code]).toEqual([409, 'INTERVIEW_ALREADY_SCHEDULED']);
    expect(second.body.error).toBe('This worker already has an interview booked. Change or cancel it first.');
    expect(await openFor(IDS.APP2)).toHaveLength(1);
    expect(await db.selectFrom('notification_outbox').select('id').execute()).toHaveLength(outboxBefore.length);
  });

  it('refuses the existing seeded interview too, and of parallel bookings only one wins', async () => {
    await onApp1();
    expect((await book('employer', IDS.APP1)).body.code).toBe('INTERVIEW_ALREADY_SCHEDULED');
    await setPayments(false);
    const results = await Promise.all([1, 2, 3].map(() => book('otherEmployer', IDS.APP2)));
    expect(results.map(r => r.status).sort()).toEqual([201, 409, 409]);
  });

  it.each(['completed', 'cancelled', 'no-show'])('allows a new booking once the earlier interview is %s', async status => {
    await onApp1();
    await db.updateTable('scheduled_interviews').set({ status }).where('id', '=', IDS.I1).execute();
    expect((await book('employer', IDS.APP1)).status).toBe(201);
  });

  it('is held by the database: a second scheduled row for one application is rejected', async () => {
    await onApp1();
    const row = await db.selectFrom('scheduled_interviews').selectAll().where('id', '=', IDS.I1).executeTakeFirstOrThrow();
    const { id: _id, ...copy } = row;
    await expect(db.insertInto('scheduled_interviews').values(copy).execute()).rejects.toMatchObject({
      code: '23505',
      constraint: 'uq_scheduled_interviews_open_per_application',
    });
    await db.insertInto('scheduled_interviews').values({ ...copy, status: 'cancelled' }).execute();
  });
});
