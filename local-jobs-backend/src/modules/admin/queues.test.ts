import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const outbox = (userId: string) => db.selectFrom('notification_outbox').select(['template', 'params']).where('user_id', '=', userId).execute();

describe('review queues', () => {
  it('lists the oldest first with SLA age: amber over 24 h, red over 48 h', async () => {
    await db.updateTable('worker_profiles').set({ verification_status: 'pending', created_at: hoursAgo(10) }).where('user_id', '=', IDS.W1).execute();
    await db.updateTable('worker_profiles').set({ verification_status: 'pending', created_at: hoursAgo(30), aadhaar_front_url: 'cld:job-platform/workers/user-worker-2/aadhaar_front-1' }).where('user_id', '=', IDS.W2).execute();
    await db.insertInto('reports').values({ reporter_id: IDS.W1, reported_user_id: IDS.E2, reason: 'fraud', description: 'x', status: 'pending', created_at: hoursAgo(60) }).execute();

    const workers = await as('admin').get('/api/admin/queues/worker_id_check');
    expect(workers.body.data.map((w: { user_id: string; sla: string }) => [w.user_id, w.sla])).toEqual([[IDS.W2, 'amber'], [IDS.W1, 'ok']]);
    const reports = await as('admin').get('/api/admin/queues/reports');
    expect(reports.body.data.map((r: { sla: string }) => r.sla)).toContain('red');
    const summary = await as('admin').get('/api/admin/queues');
    expect(summary.body.data.reports).toMatchObject({ sla: 'red' });
  });

  it('pages a long queue with a real total', async () => {
    await db.updateTable('employer_profiles').set({ verification_status: 'pending' }).execute();
    const res = await as('admin').get('/api/admin/queues/employer_verification?limit=1&page=2');
    expect(res.body.pagination).toMatchObject({ page: 2, limit: 1, total: 2, totalPages: 2 });
    expect(res.body.data).toHaveLength(1);
  });

  it('shows an approved employer who changed a tax id as a re-verification', async () => {
    await as('employer').put('/api/employers/profile').send({ gst_number: '29ABCDE1234F1Z5' });
    const res = await as('admin').get('/api/admin/queues/employer_verification');
    expect(res.body.data).toContainEqual(expect.objectContaining({ user_id: IDS.E1, is_reverification: true }));
  });

  it('bulk approves, audits each item and tells the user', async () => {
    await db.updateTable('worker_profiles').set({ verification_status: 'pending' }).execute();
    const res = await as('admin').post('/api/admin/queues/worker_id_check/decisions').send({ decision: 'approve', ids: [IDS.W1, IDS.W2] });
    expect(res.body.data).toEqual({ decided: expect.arrayContaining([IDS.W1, IDS.W2]), skipped: [], blocked: [] });
    const logs = await db.selectFrom('admin_logs').select(['admin_id', 'target_id']).where('action', '=', 'verify_worker').execute();
    expect(logs).toHaveLength(2);
    expect(logs[0].admin_id).toBe(IDS.A1);
    expect(await outbox(IDS.W1)).toEqual([{ template: 'account_verified', params: {} }]);
  });

  it('requires a reason to reject, stores it and passes it on', async () => {
    await db.updateTable('employer_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.E2).execute();
    const send = (body: object) => as('admin').post('/api/admin/queues/employer_verification/decisions').send(body);
    expect((await send({ decision: 'reject', ids: [IDS.E2] })).status).toBe(400);
    expect((await send({ decision: 'reject', ids: [IDS.E2], reason: 'GSTIN does not match the certificate' })).status).toBe(200);
    const profile = await db.selectFrom('employer_profiles').select(['verification_status', 'rejection_reason']).where('user_id', '=', IDS.E2).executeTakeFirstOrThrow();
    expect(profile).toEqual({ verification_status: 'rejected', rejection_reason: 'GSTIN does not match the certificate' });
    expect(await outbox(IDS.E2)).toEqual([{ template: 'account_rejected', params: { reason: 'GSTIN does not match the certificate', reasonCode: null } }]);
  });

  it('skips items someone else already decided instead of overwriting them', async () => {
    await db.updateTable('worker_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.W1).execute();
    await db.updateTable('worker_profiles').set({ verification_status: 'approved' }).where('user_id', '=', IDS.W2).execute();
    const res = await as('admin').post('/api/admin/queues/worker_id_check/decisions').send({ decision: 'approve', ids: [IDS.W1, IDS.W2] });
    expect(res.body.data).toEqual({ decided: [IDS.W1], skipped: [IDS.W2], blocked: [] });
  });

  it('bulk approves and rejects flagged jobs and closes reports', async () => {
    const jobs = await as('admin').post('/api/admin/queues/flagged_jobs/decisions').send({ decision: 'reject', ids: [IDS.J2], reason_code: 'asks_for_money', reason: 'Asks for a fee' });
    expect(jobs.body.data.decided).toEqual([IDS.J2]);
    expect((await db.selectFrom('jobs').select('status').where('id', '=', IDS.J2).executeTakeFirstOrThrow()).status).toBe('cancelled');
    const reports = await as('admin').post('/api/admin/queues/reports/decisions').send({ decision: 'reject', ids: [IDS.R1], reason: 'Not a scam' });
    expect(reports.body.data.decided).toEqual([IDS.R1]);
    const report = await db.selectFrom('reports').select(['status', 'admin_notes', 'resolved_by']).where('id', '=', IDS.R1).executeTakeFirstOrThrow();
    expect(report).toEqual({ status: 'dismissed', admin_notes: 'Not a scam', resolved_by: IDS.A1 });
  });

  it('refuses more than 50 ids and unknown queues', async () => {
    const ids = Array.from({ length: 51 }, (_, i) => `x${i}`);
    expect((await as('admin').post('/api/admin/queues/reports/decisions').send({ decision: 'approve', ids })).status).toBe(400);
    expect((await as('admin').get('/api/admin/queues/applications')).status).toBe(400);
  });
});

describe('user 360 and the audit log', () => {
  it('shows an employer profile, jobs, payments, ledger and the trail about them', async () => {
    await as('admin').put(`/api/admin/users/${IDS.E1}/ban`);
    const res = await as('admin').get(`/api/admin/users/${IDS.E1}/360`);
    expect(res.status).toBe(200);
    const body = res.body.data;
    expect(body.account).toMatchObject({ id: IDS.E1, role: 'employer', is_active: false });
    expect(body.profile).toHaveProperty('business_name');
    expect(body.activity_kind).toBe('jobs');
    expect(body.activity.length).toBeGreaterThan(0);
    expect(body.audit).toContainEqual(expect.objectContaining({ action: 'ban_user', admin_id: IDS.A1 }));
    expect(body).not.toHaveProperty('account.aadhaar_number');
    expect(Array.isArray(body.unlocks)).toBe(true);
  });

  it('shows a worker’s applications and never an Aadhaar number', async () => {
    const res = await as('admin').get(`/api/admin/users/${IDS.W1}/360`);
    expect(res.body.data.activity_kind).toBe('applications');
    expect(JSON.stringify(res.body.data)).not.toContain('aadhaar_number');
  });

  it('lists the contact unlocks on both sides', async () => {
    await sql`select * from unlock_contact(${IDS.E1}, ${IDS.W1}, ${IDS.APP1})`.execute(db);
    for (const id of [IDS.W1, IDS.E1]) {
      const res = await as('admin').get(`/api/admin/users/${id}/360`);
      expect(res.body.data.unlocks).toEqual([expect.objectContaining({ employer_id: IDS.E1, worker_id: IDS.W1, credits_spent: 1 })]);
    }
  });

  it('is 404 for an unknown user', async () => {
    expect((await as('admin').get('/api/admin/users/nobody/360')).status).toBe(404);
  });

  it('searches users by phone or name and pages', async () => {
    const byName = await as('admin').get('/api/admin/users?q=ravi');
    expect(byName.body.data.map((u: { id: string }) => u.id)).toContain(IDS.W1);
    expect(byName.body.pagination.total).toBeGreaterThan(0);
  });

  it('filters the audit log by target and action', async () => {
    await as('admin').put(`/api/admin/users/${IDS.W2}/ban`);
    await as('admin').put(`/api/admin/users/${IDS.W2}/unban`);
    const res = await as('admin').get(`/api/admin/audit-logs?target_id=${IDS.W2}&action=ban_user`);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ action: 'ban_user', admin_id: IDS.A1, target_type: 'user' });
  });
});
