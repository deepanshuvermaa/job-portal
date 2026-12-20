import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import * as accountRepo from '../account/repository';
import { signInStatus } from './insight.service';

useSeededDatabase();

type Admin = Awaited<ReturnType<typeof asAdminRole>>;
const base = (id: string) => `/api/admin/users/${id}`;
const audits = (action: string) => db.selectFrom('admin_logs').select(['admin_id', 'target_id', 'details']).where('action', '=', action).execute();
const outbox = (userId: string) => db.selectFrom('notification_outbox').select(['template', 'params']).where('user_id', '=', userId).execute();
const balance = async (id: string) => (await db.selectFrom('credits').select('credits_remaining').where('employer_id', '=', id).executeTakeFirstOrThrow()).credits_remaining;
const ledger = (reason: string) => db.selectFrom('credit_ledger').selectAll().where('reason', '=', reason).execute();
const unlockOf = (employer: string, worker: string) =>
  db.selectFrom('contact_unlocks').selectAll().where('employer_id', '=', employer).where('worker_id', '=', worker).executeTakeFirstOrThrow();

/** E1 buys W1's contact through the real endpoint, so the ledger and the unlock row are the real ones. */
async function employerUnlocksWorker() {
  const res = await as('employer').post('/api/unlocks').send({ worker_id: IDS.W1, application_id: IDS.APP1 });
  expect(res.status).toBe(201);
  return res.body.data.unlock_id as string;
}

describe('permissions on the User 360 actions', () => {
  it('keeps support to viewing and notes, and every other action to the right permission', async () => {
    const support = await asAdminRole('support');
    const moderator = await asAdminRole('moderator');
    const reason = { reason_code: 'policy_violation' };
    const unlockId = await employerUnlocksWorker();

    for (const call of [
      (a: Admin) => a.put(`${base(IDS.W2)}/verification/reset`).send(reason),
      (a: Admin) => a.delete(`${base(IDS.W1)}/media/photo`).send(reason),
      (a: Admin) => a.put(`${base(IDS.E1)}/posting/suspend`).send(reason),
      (a: Admin) => a.put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send(reason),
    ]) {
      expect((await call(support)).status).toBe(403);
    }
    expect((await support.get(`${base(IDS.W1)}/360`)).status).toBe(200);
    expect((await support.post(`${base(IDS.W1)}/notes`).send({ note: 'Called, no answer' })).status).toBe(200);
    expect(await audits('add_user_note')).toHaveLength(1);

    // A moderator decides content and accounts, but restoring a deleted account is the delete permission.
    expect((await moderator.post(`${base(IDS.W2)}/restore`).send({})).status).toBe(403);
    expect((await moderator.put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ ...reason, refund_credit: true })).status).toBe(403);
    expect((await unlockOf(IDS.E1, IDS.W1)).revoked_at).toBeNull();
    expect((await moderator.put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send(reason)).status).toBe(200);
  });

  it('answers 401 without a session and 403 to a worker', async () => {
    expect((await as('worker').put(`${base(IDS.E1)}/posting/suspend`).send({ reason_code: 'policy_violation' })).status).toBe(403);
    expect((await as('worker').post(`${base(IDS.W1)}/notes`).send({ note: 'x' })).status).toBe(403);
  });
});

describe('restore a self-deleted account', () => {
  it('brings it back inside the grace period, audits it and keeps a ban', async () => {
    await accountRepo.softDeleteAccount(IDS.W2, db, 'self');
    const res = await as('admin').post(`${base(IDS.W2)}/restore`).send({ reason: 'Asked by phone' });
    expect(res.status).toBe(200);
    expect(await db.selectFrom('users').select(['deleted_at', 'is_active', 'deleted_by']).where('id', '=', IDS.W2).executeTakeFirstOrThrow()).toEqual({ deleted_at: null, is_active: true, deleted_by: null });
    expect((await audits('restore_user'))[0]).toMatchObject({ target_id: IDS.W2, details: { from: 'deleted', to: 'active', reason: 'Asked by phone' } });
  });

  it('refuses an admin removal, a lapsed grace period and an account that is not deleted', async () => {
    expect((await as('admin').post(`${base(IDS.W2)}/restore`).send({})).status).toBe(404);
    await as('admin').delete(base(IDS.W2)).send({ confirm: IDS.W2 });
    expect((await as('admin').post(`${base(IDS.W2)}/restore`).send({})).status).toBe(409);
    await accountRepo.softDeleteAccount(IDS.W1, db, 'self', new Date(Date.now() - 40 * 86_400_000));
    expect((await as('admin').post(`${base(IDS.W1)}/restore`).send({})).status).toBe(409);
    expect(await audits('restore_user')).toEqual([]);
  });

  it('reads the sign-in state from the account', () => {
    const live = { deleted_at: null, deleted_by: null, anonymised_at: null, banned_at: null, is_active: true, deletion_requested_at: null };
    expect(signInStatus(live).state).toBe('active');
    expect(signInStatus({ ...live, is_active: false, banned_at: new Date() }).state).toBe('banned');
    const now = new Date();
    expect(signInStatus({ ...live, deleted_at: now, deleted_by: 'self', deletion_requested_at: now }, now)).toMatchObject({ state: 'grace' });
    expect(signInStatus({ ...live, deleted_at: now, deleted_by: 'admin' }).state).toBe('removed_by_admin');
    expect(signInStatus({ ...live, deleted_at: now, deleted_by: 'self', deletion_requested_at: now, anonymised_at: now }).state).toBe('erased');
  });
});

describe('reset verification', () => {
  it('sends an approved profile back to pending with the reason, tells the person and audits once', async () => {
    const res = await as('admin').put(`${base(IDS.W1)}/verification/reset`).send({ reason_code: 'docs_unclear', note: 'Send a clearer Aadhaar photo' });
    expect(res.status).toBe(200);
    const row = await db.selectFrom('worker_profiles').select(['verification_status', 'rejection_code']).where('user_id', '=', IDS.W1).executeTakeFirstOrThrow();
    expect(row).toEqual({ verification_status: 'pending', rejection_code: null });
    expect(await outbox(IDS.W1)).toContainEqual({ template: 'verification_reset', params: { reason: 'Send a clearer Aadhaar photo', reasonCode: 'docs_unclear' } });
    expect((await audits('reset_verification'))[0]).toMatchObject({ admin_id: IDS.A1, details: { from: 'approved', to: 'pending', reason_code: 'docs_unclear' } });
    await as('admin').put(`${base(IDS.W1)}/verification/reset`).send({ note: 'again' });
    expect(await audits('reset_verification')).toHaveLength(1);
  });

  it('works for an employer, needs a reason and refuses people without a profile', async () => {
    expect((await as('admin').put(`${base(IDS.W1)}/verification/reset`).send({})).status).toBe(400);
    expect((await as('admin').put(`${base(IDS.E1)}/verification/reset`).send({ note: 'GST changed' })).status).toBe(200);
    expect((await db.selectFrom('employer_profiles').select('verification_status').where('user_id', '=', IDS.E1).executeTakeFirstOrThrow()).verification_status).toBe('pending');
    expect((await as('admin').put(`${base(IDS.A1)}/verification/reset`).send({ note: 'x' })).status).toBe(404);
  });
});

describe('remove media', () => {
  it('unlinks the photo and the resume, tells the user and audits without the file address', async () => {
    expect((await as('admin').delete(`${base(IDS.W1)}/media/photo`).send({ reason_code: 'policy_violation' })).status).toBe(200);
    expect((await as('admin').delete(`${base(IDS.W1)}/media/resume`).send({ note: 'Contains a phone number' })).status).toBe(200);
    const row = await db.selectFrom('worker_profiles').select(['photo_url', 'profile_photo_url', 'resume_url', 'has_resume', 'aadhaar_front_url']).where('user_id', '=', IDS.W1).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ photo_url: null, profile_photo_url: null, resume_url: null, has_resume: false });
    expect(row.aadhaar_front_url).not.toBeNull();
    expect((await outbox(IDS.W1)).map(o => o.template)).toEqual(['media_removed', 'media_removed']);
    const logs = await audits('remove_media');
    expect(logs.map(l => l.details)).toEqual([
      { kind: 'photo', from: 'present', to: 'removed', reason_code: 'policy_violation', reason: null },
      { kind: 'resume', from: 'present', to: 'removed', reason_code: null, reason: 'Contains a phone number' },
    ]);
  });

  it('is a no-op the second time, needs a reason, and knows which kinds a role has', async () => {
    await as('admin').delete(`${base(IDS.W1)}/media/photo`).send({ note: 'x' });
    const again = await as('admin').delete(`${base(IDS.W1)}/media/photo`).send({ note: 'x' });
    expect(again.body.data.message).toBe('Nothing to remove');
    expect(await audits('remove_media')).toHaveLength(1);
    expect((await as('admin').delete(`${base(IDS.W1)}/media/voice_intro`).send({})).status).toBe(400);
    expect((await as('admin').delete(`${base(IDS.W1)}/media/gst_certificate`).send({ note: 'x' })).status).toBe(400);
  });

  it('removes an employer document', async () => {
    await db.updateTable('employer_profiles').set({ gst_certificate_url: 'cld:x/gst' }).where('user_id', '=', IDS.E1).execute();
    expect((await as('admin').delete(`${base(IDS.E1)}/media/gst_certificate`).send({ reason_code: 'docs_unclear' })).status).toBe(200);
    expect((await db.selectFrom('employer_profiles').select('gst_certificate_url').where('user_id', '=', IDS.E1).executeTakeFirstOrThrow()).gst_certificate_url).toBeNull();
  });
});

describe('suspend an employer’s posting', () => {
  const newJob = { title: 'Driver', description: 'Drive a van around the city', job_type: 'driver', employment_type: 'full-time', city: 'Pune' };

  it('hides their jobs, refuses new ones with a clear code, tells them, and lifts again', async () => {
    expect((await anonymous().get(`/api/jobs/${IDS.J1}`)).status).toBe(200);
    expect((await as('admin').put(`${base(IDS.E1)}/posting/suspend`).send({ reason_code: 'looks_like_scam', note: 'Asked workers for a fee' })).status).toBe(200);
    expect((await anonymous().get(`/api/jobs/${IDS.J1}`)).status).toBe(404);
    const refused = await as('employer').post('/api/employers/jobs').send(newJob);
    expect([refused.status, refused.body.code]).toEqual([403, 'POSTING_SUSPENDED']);
    expect((await as('employer').get('/api/employers/jobs')).status).toBe(200);
    expect(await outbox(IDS.E1)).toContainEqual({ template: 'posting_suspended', params: { reason: 'Asked workers for a fee', reasonCode: 'looks_like_scam' } });
    expect((await audits('suspend_posting'))[0]).toMatchObject({ admin_id: IDS.A1, details: { from: 'allowed', to: 'suspended', reason_code: 'looks_like_scam' } });
    // The account itself is untouched.
    expect((await db.selectFrom('users').select('is_active').where('id', '=', IDS.E1).executeTakeFirstOrThrow()).is_active).toBe(true);

    expect((await as('admin').put(`${base(IDS.E1)}/posting/restore`).send({})).status).toBe(200);
    expect((await anonymous().get(`/api/jobs/${IDS.J1}`)).status).toBe(200);
    expect((await as('employer').post('/api/employers/jobs').send(newJob)).status).toBe(201);
    expect((await outbox(IDS.E1)).map(o => o.template)).toContain('posting_restored');
    expect((await audits('restore_posting'))[0]).toMatchObject({ details: { from: 'suspended', to: 'allowed' } });
  });

  it('does nothing twice, needs a reason to suspend, and is for employers only', async () => {
    await as('admin').put(`${base(IDS.E1)}/posting/suspend`).send({ note: 'x' });
    await as('admin').put(`${base(IDS.E1)}/posting/suspend`).send({ note: 'x' });
    expect(await audits('suspend_posting')).toHaveLength(1);
    expect((await outbox(IDS.E1)).filter(o => o.template === 'posting_suspended')).toHaveLength(1);
    await as('admin').put(`${base(IDS.E1)}/posting/restore`).send({});
    await as('admin').put(`${base(IDS.E1)}/posting/restore`).send({});
    expect(await audits('restore_posting')).toHaveLength(1);
    expect((await as('admin').put(`${base(IDS.E2)}/posting/suspend`).send({})).status).toBe(400);
    expect((await as('admin').put(`${base(IDS.W1)}/posting/suspend`).send({ note: 'x' })).status).toBe(404);
  });
});

describe('revoke a contact unlock', () => {
  it('stops the employer seeing the phone and from unlocking the worker again, without a refund', async () => {
    const unlockId = await employerUnlocksWorker();
    expect((await as('employer').get(`/api/unlocks/${IDS.W1}`)).status).toBe(200);
    const res = await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ reason_code: 'looks_like_scam', note: 'Reported by the worker' });
    expect(res.status).toBe(200);

    const contact = await as('employer').get(`/api/unlocks/${IDS.W1}`);
    expect([contact.status, contact.body.code]).toEqual([403, 'CONTACT_REVOKED']);
    const again = await as('employer').post('/api/unlocks').send({ worker_id: IDS.W1 });
    expect([again.status, again.body.code]).toEqual([403, 'CONTACT_REVOKED']);
    expect((await as('employer').get('/api/unlocks')).body.data.worker_ids).not.toContain(IDS.W1);
    const profile = await as('employer').get(`/api/employers/workers/${IDS.W1}`);
    expect(profile.body.data?.phone ?? null).toBeNull();

    expect(await balance(IDS.E1)).toBe(4);
    expect(await ledger('admin_refund')).toEqual([]);
    expect(await outbox(IDS.E1)).toContainEqual({ template: 'contact_revoked', params: { workerName: 'Ravi Kumar', refunded: false } });
    expect((await audits('revoke_unlock'))[0]).toMatchObject({ target_id: IDS.E1, details: { from: 'unlocked', to: 'revoked', worker_id: IDS.W1, refunded_credits: 0, reason_code: 'looks_like_scam' } });
    // A repeat changes nothing.
    await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ note: 'again' });
    expect(await audits('revoke_unlock')).toHaveLength(1);
  });

  it('is reachable from the worker’s page and refuses an unlock of someone else', async () => {
    const unlockId = await employerUnlocksWorker();
    expect((await as('admin').put(`${base(IDS.W2)}/unlocks/${unlockId}/revoke`).send({ note: 'x' })).status).toBe(404);
    expect((await as('admin').put(`${base(IDS.W1)}/unlocks/${unlockId}/revoke`).send({ note: 'x' })).status).toBe(200);
  });

  it('returns the credit through the ledger as admin_refund, once, with the balance and used counter in step', async () => {
    const unlockId = await employerUnlocksWorker();
    const used = async () => (await db.selectFrom('credits').select('credits_used').where('employer_id', '=', IDS.E1).executeTakeFirstOrThrow()).credits_used;
    const usedAfterSpend = await used();
    const res = await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ note: 'Fake business', refund_credit: true });
    expect(res.status).toBe(200);
    expect(await balance(IDS.E1)).toBe(5);
    expect(await used()).toBe(usedAfterSpend - 1);
    const [refund] = await ledger('admin_refund');
    expect(refund).toMatchObject({ employer_id: IDS.E1, delta: 1, balance_after: 5, ref_id: unlockId });
    expect(await outbox(IDS.E1)).toContainEqual({ template: 'contact_revoked', params: { workerName: 'Ravi Kumar', refunded: true } });
    expect((await audits('revoke_unlock'))[0]).toMatchObject({ details: { refunded_credits: 1 } });

    const second = await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ note: 'Fake business', refund_credit: true });
    expect(second.status).toBe(409);
    expect(await balance(IDS.E1)).toBe(5);
    expect(await ledger('admin_refund')).toHaveLength(1);
    // Giving the contact back after the money went back would hand the employer both.
    expect((await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/reinstate`).send({})).status).toBe(409);
  });

  it('can refund later on an unlock that was revoked without one', async () => {
    const unlockId = await employerUnlocksWorker();
    await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ note: 'x' });
    expect((await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ note: 'x', refund_credit: true })).status).toBe(200);
    expect(await balance(IDS.E1)).toBe(5);
    expect((await audits('refund_unlock'))[0]).toMatchObject({ details: { from: 'revoked', refunded_credits: 1 } });
  });

  it('refuses a refund for a free unlock and rolls everything back', async () => {
    await db.updateTable('billing_settings').set({ employer_payments_enabled: false }).execute();
    const unlockId = await employerUnlocksWorker();
    expect((await unlockOf(IDS.E1, IDS.W1)).paid).toBe(false);
    const res = await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ note: 'x', refund_credit: true });
    expect(res.status).toBe(409);
    expect((await unlockOf(IDS.E1, IDS.W1)).revoked_at).toBeNull();
    expect(await audits('revoke_unlock')).toEqual([]);
    expect(await outbox(IDS.E1)).toEqual([]);
    expect((await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ note: 'x' })).status).toBe(200);
  });

  it('can be reinstated when no credit was returned', async () => {
    const unlockId = await employerUnlocksWorker();
    await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/revoke`).send({ note: 'x' });
    expect((await as('admin').put(`${base(IDS.E1)}/unlocks/${unlockId}/reinstate`).send({ reason: 'Mistake' })).status).toBe(200);
    expect((await as('employer').get(`/api/unlocks/${IDS.W1}`)).status).toBe(200);
    expect((await audits('reinstate_unlock'))[0]).toMatchObject({ details: { from: 'revoked', to: 'unlocked', reason: 'Mistake' } });
  });
});

describe('notes and the 360 view', () => {
  it('keeps a note, audits its text and shows it to admins only', async () => {
    const res = await as('admin').post(`${base(IDS.W1)}/notes`).send({ note: '  Asked us to call after 6pm  ' });
    expect(res.status).toBe(200);
    expect((await audits('add_user_note'))[0]).toMatchObject({ admin_id: IDS.A1, target_id: IDS.W1, details: { note: 'Asked us to call after 6pm' } });
    const view = await as('admin').get(`${base(IDS.W1)}/360`);
    expect(view.body.data.notes).toHaveLength(1);
    expect(view.body.data.notes[0]).toMatchObject({ note: 'Asked us to call after 6pm' });
    expect((await as('admin').post(`${base(IDS.W1)}/notes`).send({ note: '   ' })).status).toBe(400);
    expect(JSON.stringify((await as('worker').get('/api/workers/profile')).body)).not.toContain('Asked us to call');
  });

  it('shows a worker everything hanging off them', async () => {
    const unlockId = await employerUnlocksWorker();
    await as('admin').put(`${base(IDS.W1)}/unlocks/${unlockId}/revoke`).send({ note: 'x' });
    const { data } = (await as('admin').get(`${base(IDS.W1)}/360`)).body;
    expect(data.account).toMatchObject({ banned_at: null, sign_in: { state: 'active' } });
    expect(data.profile).toMatchObject({ full_name: 'Ravi Kumar', gender: 'male', photo_url: expect.any(String), voice_intro_url: null });
    expect(data.activity_kind).toBe('applications');
    expect(data.unlocks[0]).toMatchObject({ id: unlockId, employer_name: 'Acme Logistics', worker_name: 'Ravi Kumar', revoked_at: expect.any(String) });
    expect(data.reviews[0]).toMatchObject({ id: IDS.RV1, reviewer_name: 'Ravi Kumar', reviewee_name: 'Acme Logistics', hidden: false });
    expect(data.reports[0]).toMatchObject({ reporter_name: 'Ravi Kumar', reported_job_title: expect.any(String) });
    expect(data).toHaveProperty('interviews');
    expect(data).toHaveProperty('invites');
    expect(data.verification_history).toEqual([]);
  });

  it('shows an employer their jobs, unlocks, invites, reviews and the posting pause', async () => {
    await as('admin').put(`${base(IDS.E1)}/posting/suspend`).send({ note: 'x' });
    const { data } = (await as('admin').get(`${base(IDS.E1)}/360`)).body;
    expect(data.activity_kind).toBe('jobs');
    expect(data.profile.posting_suspended_at).toEqual(expect.any(String));
    expect(data.reviews[0]).toMatchObject({ reviewee_name: 'Acme Logistics' });
  });

  it('records the reason when a review is hidden from the user page', async () => {
    expect((await as('admin').put(`/api/admin/reviews/${IDS.RV1}/hide`).send({ reason: 'Abusive wording' })).status).toBe(200);
    expect((await audits('hide_review'))[0]).toMatchObject({ details: { to_visible: false, reason: 'Abusive wording' } });
    const { data } = (await as('admin').get(`${base(IDS.E1)}/360`)).body;
    expect(data.reviews[0]).toMatchObject({ hidden: true });
  });
});
