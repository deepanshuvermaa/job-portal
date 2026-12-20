import { describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, PHONES, signAccess } from '../../../test/helpers/fixtures';
import { firebaseToken } from '../../../test/helpers/mocks';
import { anonymiseDueAccounts } from './service';

useSeededDatabase();

const consent = { terms_accepted: true, terms_version: '2026-12-draft' };
const userRow = (id: string) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
const signIn = (phone: string) => anonymous().post('/api/firebase-auth/verify').send({ firebaseToken: firebaseToken('any-uid', phone) });
const offProviders = { deleteAssets: async () => 'deleted' as const, deleteAuthUser: async () => 'deleted' as const };

describe('signing back in during the deletion grace period (W-03)', () => {
  it('restores a self-deleted worker and cancels the erasure', async () => {
    await as('worker').post('/api/account/delete-request');

    const res = await signIn(PHONES.W1);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ isNewUser: false, accountRestored: true, user: { id: IDS.W1, role: 'worker' } });
    expect(await userRow(IDS.W1)).toMatchObject({ deleted_at: null, deletion_requested_at: null, deleted_by: null, is_active: true });
    expect((await as('worker').get('/api/auth/me')).status).toBe(200);
    expect(await anonymiseDueAccounts(db, new Date(Date.now() + 40 * 86_400_000), offProviders)).toBe(0);
  });

  it('brings an employer’s jobs back, but not a job they had removed before', async () => {
    const removedEarlier = new Date(Date.now() - 5 * 86_400_000);
    await db.updateTable('jobs').set({ deleted_at: removedEarlier }).where('id', '=', IDS.J2).execute();
    await as('employer').post('/api/account/delete-request');
    expect((await anonymous().get(`/api/jobs/${IDS.J1}`)).status).toBe(404);

    expect((await signIn(PHONES.E1)).body.data.accountRestored).toBe(true);

    expect((await anonymous().get(`/api/jobs/${IDS.J1}`)).status).toBe(200);
    expect((await db.selectFrom('jobs').select('deleted_at').where('id', '=', IDS.J2).executeTakeFirstOrThrow()).deleted_at).toEqual(removedEarlier);
  });

  it('restores on registration too, and keeps the role check', async () => {
    await as('worker').post('/api/account/delete-request');
    const wrongRole = await anonymous().post('/api/firebase-auth/register/employer').send({ firebaseToken: firebaseToken('x', PHONES.W1), ...consent, business_name: 'Shop' });
    expect(wrongRole.status).toBe(409);
    expect((await userRow(IDS.W1)).deleted_at).not.toBeNull();

    const res = await anonymous().post('/api/firebase-auth/register/worker').send({ firebaseToken: firebaseToken('x', PHONES.W1), ...consent, full_name: 'Ravi K' });

    expect(res.status).toBe(200);
    expect(res.body.data.accountRestored).toBe(true);
    expect((await userRow(IDS.W1)).deleted_at).toBeNull();
  });

  it('reports no restore for an ordinary sign-in', async () => {
    expect((await signIn(PHONES.W1)).body.data.accountRestored).toBe(false);
  });

  it('lets the phone sign up as a new user once erasure has run', async () => {
    await as('worker').post('/api/account/delete-request');
    await db.updateTable('users').set({ deletion_requested_at: new Date(Date.now() - 31 * 86_400_000) }).where('id', '=', IDS.W1).execute();
    await anonymiseDueAccounts(db, new Date(), offProviders);

    const res = await anonymous().post('/api/firebase-auth/verify').send({ firebaseToken: firebaseToken('fresh-uid', PHONES.W1), role: 'worker' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ isNewUser: true, accountRestored: false, user: { id: 'fresh-uid' } });
  });
});

describe('an account an admin removed or banned (A-16)', () => {
  it('stays removed: sign-in and registration answer ACCOUNT_DELETED, and nothing is restored', async () => {
    await as('admin').delete(`/api/admin/users/${IDS.W2}`).send({ confirm: IDS.W2 });
    expect(await userRow(IDS.W2)).toMatchObject({ deleted_by: 'admin' });

    const login = await signIn(PHONES.W2);
    expect([login.status, login.body.code]).toEqual([403, 'ACCOUNT_DELETED']);
    const register = await anonymous().post('/api/firebase-auth/register/worker').send({ firebaseToken: firebaseToken('x', PHONES.W2), ...consent, full_name: 'X' });
    expect([register.status, register.body.code]).toEqual([403, 'ACCOUNT_DELETED']);
    expect((await userRow(IDS.W2)).deleted_at).not.toBeNull();
  });

  it('answers a banned sign-in with ACCOUNT_SUSPENDED, and an open session on any call', async () => {
    await as('admin').put(`/api/admin/users/${IDS.W2}/ban`);
    const login = await signIn(PHONES.W2);
    expect([login.status, login.body.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);

    const call = await anonymous().get('/api/workers/profile').set('Authorization', `Bearer ${signAccess(IDS.W2, 'worker')}`);
    expect([call.status, call.body.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);
  });
});

describe('closing an employer’s jobs when the account goes (A-18)', () => {
  const application = (id: string) => db.selectFrom('applications').select(['status', 'closed_reason']).where('id', '=', id).executeTakeFirstOrThrow();
  const job = (id: string) => db.selectFrom('jobs').select('status').where('id', '=', id).executeTakeFirstOrThrow();
  const outbox = () => db.selectFrom('notification_outbox').select('user_id').where('template', '=', 'application_closed').execute();

  it('closes the jobs and waiting applications at once when an admin removes the employer', async () => {
    await as('admin').delete(`/api/admin/users/${IDS.E1}`).send({ confirm: IDS.E1 });

    expect((await job(IDS.J1)).status).toBe('cancelled');
    expect((await job(IDS.J2)).status).toBe('cancelled');
    expect(await application(IDS.APP1)).toEqual({ status: 'rejected', closed_reason: 'employer_removed' });
    expect(await outbox()).toContainEqual({ user_id: IDS.W1 });
  });

  it('waits for the end of the grace period when the employer deletes themselves', async () => {
    await as('employer').post('/api/account/delete-request');
    expect((await job(IDS.J1)).status).toBe('open');
    expect((await application(IDS.APP1)).status).toBe('shortlisted');

    await db.updateTable('users').set({ deletion_requested_at: new Date(Date.now() - 31 * 86_400_000) }).where('id', '=', IDS.E1).execute();
    await anonymiseDueAccounts(db, new Date(), offProviders);

    expect((await job(IDS.J1)).status).toBe('cancelled');
    expect(await application(IDS.APP1)).toEqual({ status: 'rejected', closed_reason: 'employer_removed' });
    expect(await outbox()).toContainEqual({ user_id: IDS.W1 });
  });
});
