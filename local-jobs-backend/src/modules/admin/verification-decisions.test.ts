import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const verifyWorker = (body: object, id: string = IDS.W2) => as('admin').put(`/api/admin/workers/${id}/verify`).send(body);
const profile = () =>
  db.selectFrom('worker_profiles').select(['verification_status', 'rejection_code', 'rejection_reason']).where('user_id', '=', IDS.W2).executeTakeFirstOrThrow();
const outbox = (userId: string) => db.selectFrom('notification_outbox').select(['template', 'params']).where('user_id', '=', userId).execute();

describe('the single verify API (A-11)', () => {
  it('needs a reason to reject and never sends a profile back to pending', async () => {
    expect((await verifyWorker({ status: 'rejected' })).status).toBe(400);
    expect((await verifyWorker({ status: 'rejected', rejection_reason: '   ' })).status).toBe(400);
    expect((await verifyWorker({ status: 'pending' })).status).toBe(400);
    expect((await profile()).verification_status).toBe('pending');
  });

  it('stores the preset and the note, audits the change and tells the user through the catalog', async () => {
    expect((await verifyWorker({ status: 'rejected', reason_code: 'docs_unclear', rejection_reason: 'Photo is cut off' })).status).toBe(200);
    expect(await profile()).toEqual({ verification_status: 'rejected', rejection_code: 'docs_unclear', rejection_reason: 'Photo is cut off' });
    expect(await outbox(IDS.W2)).toEqual([{ template: 'account_rejected', params: { reason: 'Photo is cut off', reasonCode: 'docs_unclear' } }]);
    const log = await db.selectFrom('admin_logs').select('details').where('action', '=', 'verify_worker').executeTakeFirstOrThrow();
    expect(log.details).toEqual({ from: 'pending', to: 'rejected', reason_code: 'docs_unclear', reason: 'Photo is cut off' });
  });

  it('accepts a note alone, and clears the reason when it approves', async () => {
    await verifyWorker({ status: 'rejected', rejection_reason: 'Name does not match' });
    expect((await profile()).rejection_code).toBeNull();
    await verifyWorker({ status: 'approved' });
    expect(await profile()).toEqual({ verification_status: 'approved', rejection_code: null, rejection_reason: null });
    expect((await outbox(IDS.W2)).map(o => o.template)).toEqual(['account_rejected', 'account_verified']);
  });

  it('sends nothing through the old generic notice', async () => {
    await verifyWorker({ status: 'approved' });
    expect((await outbox(IDS.W2)).map(o => o.template)).not.toContain('generic_notice');
    expect((await db.selectFrom('notifications').select('id').where('user_id', '=', IDS.W2).execute())).toEqual([]);
  });

  it('answers 404 for a user without that profile', async () => {
    expect((await verifyWorker({ status: 'approved' }, IDS.E1)).status).toBe(404);
  });
});

describe('the bulk queue stores the preset too (A-06)', () => {
  it('keeps the code apart from the note', async () => {
    await db.updateTable('employer_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.E2).execute();
    const res = await as('admin').post('/api/admin/queues/employer_verification/decisions').send({ decision: 'reject', ids: [IDS.E2], reason_code: 'details_mismatch' });
    expect(res.status).toBe(200);
    const row = await db.selectFrom('employer_profiles').select(['rejection_code', 'rejection_reason']).where('user_id', '=', IDS.E2).executeTakeFirstOrThrow();
    expect(row).toEqual({ rejection_code: 'details_mismatch', rejection_reason: null });
    expect(await outbox(IDS.E2)).toEqual([{ template: 'account_rejected', params: { reason: null, reasonCode: 'details_mismatch' } }]);
  });
});

describe('the rejected person sees why and can send the profile again (A-05)', () => {
  it('exposes the reason on the worker’s and the employer’s own profile', async () => {
    await db.updateTable('worker_profiles').set({ verification_status: 'rejected', rejection_code: 'docs_unclear', rejection_reason: 'Cut off' }).where('user_id', '=', IDS.W1).execute();
    await db.updateTable('employer_profiles').set({ verification_status: 'rejected', rejection_code: 'looks_like_scam' }).where('user_id', '=', IDS.E1).execute();
    const worker = await as('worker').get('/api/workers/profile');
    expect(worker.body.data).toMatchObject({ verification_status: 'rejected', rejection_code: 'docs_unclear', rejection_reason: 'Cut off' });
    const employer = await as('employer').get('/api/employers/profile');
    expect(employer.body.data).toMatchObject({ verification_status: 'rejected', rejection_code: 'looks_like_scam' });
  });

  it('puts a rejected profile back in the queue, clears the old reason and audits it', async () => {
    await db.updateTable('worker_profiles').set({ verification_status: 'rejected', rejection_code: 'docs_unclear', rejection_reason: 'Cut off' }).where('user_id', '=', IDS.W1).execute();
    const res = await as('worker').post('/api/verification/resubmit');
    expect(res.status).toBe(200);
    const row = await db.selectFrom('worker_profiles').select(['verification_status', 'rejection_code', 'rejection_reason']).where('user_id', '=', IDS.W1).executeTakeFirstOrThrow();
    expect(row).toEqual({ verification_status: 'pending', rejection_code: null, rejection_reason: null });
    const queue = await as('admin').get('/api/admin/queues/worker_id_check');
    expect(queue.body.data.map((w: { user_id: string }) => w.user_id)).toContain(IDS.W1);
    expect(await db.selectFrom('admin_logs').select(['admin_id', 'action']).where('target_id', '=', IDS.W1).execute()).toEqual([{ admin_id: null, action: 'worker_verification_resubmitted' }]);
  });

  it('works for an employer, and refuses a profile that is not rejected', async () => {
    expect((await as('employer').post('/api/verification/resubmit')).status).toBe(409);
    await db.updateTable('employer_profiles').set({ verification_status: 'rejected' }).where('user_id', '=', IDS.E1).execute();
    expect((await as('employer').post('/api/verification/resubmit')).status).toBe(200);
  });

  it('is for workers and employers only', async () => {
    expect((await as('admin').post('/api/verification/resubmit')).status).toBe(403);
  });
});
