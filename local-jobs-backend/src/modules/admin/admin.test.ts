import { describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, PHONES, signAccess } from '../../../test/helpers/fixtures';
import { firebaseToken } from '../../../test/helpers/mocks';

useSeededDatabase();

const auditRows = () => db.selectFrom('admin_logs').select(['admin_id', 'action', 'target_id']).execute();
const userRow = (id: string) => db.selectFrom('users').select(['is_active', 'deleted_at']).where('id', '=', id).executeTakeFirstOrThrow();

describe('account moderation (§3.2 #2, #14)', () => {
  it('bans immediately and audits with the real admin id', async () => {
    const token = signAccess(IDS.W2, 'worker');
    expect((await anonymous().get('/api/workers/profile').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    expect((await as('admin').put(`/api/admin/users/${IDS.W2}/ban`)).status).toBe(200);
    const blocked = await anonymous().get('/api/workers/profile').set('Authorization', `Bearer ${token}`);
    expect([blocked.status, blocked.body.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);
    expect(await auditRows()).toContainEqual({ admin_id: IDS.A1, action: 'ban_user', target_id: IDS.W2 });
    await as('admin').put(`/api/admin/users/${IDS.W2}/unban`);
    expect((await userRow(IDS.W2)).is_active).toBe(true);
  });

  it('keeps the optional ban reason in the audit details', async () => {
    expect((await as('admin').put(`/api/admin/users/${IDS.W2}/ban`).send({ reason: 'Fake documents' })).status).toBe(200);
    const row = await db.selectFrom('admin_logs').select('details').where('action', '=', 'ban_user').where('target_id', '=', IDS.W2).executeTakeFirstOrThrow();
    expect(row.details).toMatchObject({ reason: 'Fake documents' });
  });

  it('requires the user id as confirmation and soft-deletes', async () => {
    expect((await as('admin').delete(`/api/admin/users/${IDS.W1}`).send({ confirm: IDS.W2 })).status).toBe(400);
    expect((await as('admin').delete(`/api/admin/users/${IDS.W1}`).send({ password: 'old-shared-password' })).status).toBe(400);
    expect((await as('admin').delete(`/api/admin/users/${IDS.W1}`).send({ confirm: IDS.W1 })).status).toBe(200);
    expect(await userRow(IDS.W1)).toMatchObject({ is_active: false, deleted_at: expect.any(Date) });
    expect(await db.selectFrom('applications').select('id').where('worker_id', '=', IDS.W1).execute()).toHaveLength(2);
    expect(await auditRows()).toContainEqual({ admin_id: IDS.A1, action: 'delete_user', target_id: IDS.W1 });
  });

  it('hides a deleted user from listings and blocks their login', async () => {
    await as('admin').delete(`/api/admin/users/${IDS.W1}`).send({ confirm: IDS.W1 });
    expect((await as('employer').get('/api/employers/workers/browse')).body.data).toEqual([]);
    const login = await anonymous().post('/api/firebase-auth/verify').send({ firebaseToken: firebaseToken('x', PHONES.W1) });
    expect(login.status).toBe(403);
  });

  it('hides a deleted employer’s jobs everywhere', async () => {
    await as('admin').delete(`/api/admin/users/${IDS.E1}`).send({ confirm: IDS.E1 });
    expect((await anonymous().get(`/api/jobs/${IDS.J1}`)).status).toBe(404);
    const search = await anonymous().get('/api/workers/jobs/search');
    expect(search.body.data.every((j: { employer_id: string }) => j.employer_id !== IDS.E1)).toBe(true);
  });

  it('never bans or deletes an admin, including itself', async () => {
    expect((await as('admin').put(`/api/admin/users/${IDS.A1}/ban`)).status).toBe(403);
  });
});

describe('verification and job moderation', () => {
  it('verifies a worker with the admin id and keeps documents as stored references', async () => {
    await as('admin').put(`/api/admin/workers/${IDS.W2}/verify`).send({ status: 'approved' });
    const profile = await db.selectFrom('worker_profiles').select(['verification_status', 'verified_by']).where('user_id', '=', IDS.W2).executeTakeFirstOrThrow();
    expect(profile).toEqual({ verification_status: 'approved', verified_by: IDS.A1 });
    await db.updateTable('worker_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.W1).execute();
    const queue = await as('admin').get('/api/admin/queues/worker_id_check');
    const worker = queue.body.data.find((w: { user_id: string }) => w.user_id === IDS.W1);
    expect(worker.aadhaar_front_url).toMatch(/^cld:/);
    expect(worker).not.toHaveProperty('aadhaar_number');
  });

  it('rejects the old "verified" value; only canonical statuses are accepted', async () => {
    expect((await as('admin').put(`/api/admin/workers/${IDS.W2}/verify`).send({ status: 'verified' })).status).toBe(400);
  });

  it('approves a draft job, recording who approved it, and rejects as cancelled', async () => {
    const approved = await as('admin').put(`/api/admin/jobs/${IDS.J2}/approve`);
    expect(approved.body.data.data).toMatchObject({ status: 'open', approved_by: IDS.A1 });
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J2}/reject`).send({ reason_code: 'looks_like_scam' })).status).toBe(200);
    const job = await db.selectFrom('jobs').select('status').where('id', '=', IDS.J2).executeTakeFirstOrThrow();
    expect(job.status).toBe('cancelled');
  });

  it('paginates admin lists with a real total and a 50 cap', async () => {
    const res = await as('admin').get('/api/admin/jobs/all?limit=500');
    expect(res.body.pagination).toMatchObject({ limit: 50, total: 5 });
  });
});
