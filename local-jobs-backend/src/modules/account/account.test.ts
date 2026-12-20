import { describe, expect, it } from 'vitest';
import { anonymiseDueAccounts } from './service';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, PHONES, signAccess } from '../../../test/helpers/fixtures';
import { firebaseToken } from '../../../test/helpers/mocks';

useSeededDatabase();

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const userRow = (id: string) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

describe('data export', () => {
  it('returns the worker’s own data and nothing about other people', async () => {
    const res = await as('worker').post('/api/account/export');
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.user).toMatchObject({ id: IDS.W1, phone: PHONES.W1, role: 'worker' });
    expect(data.worker_profile.full_name).toBe('Ravi Kumar');
    expect(data.applications.every((a: { worker_id: string }) => a.worker_id === IDS.W1)).toBe(true);
    expect(JSON.stringify(data)).not.toContain(PHONES.W2);
    expect(data.worker_profile).not.toHaveProperty('aadhaar_number');
  });

  it('includes an employer’s jobs, payments and ledger', async () => {
    const data = (await as('employer').post('/api/account/export')).body.data;
    expect(data.employer_profile.business_name).toBeTruthy();
    expect(data.jobs.length).toBeGreaterThan(0);
    expect(data).toHaveProperty('credit_ledger');
    expect(data.jobs.every((j: { employer_id: string }) => j.employer_id === IDS.E1)).toBe(true);
  });

  it('needs a login', async () => {
    expect((await anonymous().post('/api/account/export')).status).toBe(401);
  });
});

describe('delete request', () => {
  it('signs the user out at once and hides them, keeping the rows for 30 days', async () => {
    const res = await as('worker').post('/api/account/delete-request');
    expect(res.status).toBe(200);
    expect(res.body.data.erase_after_days).toBe(30);
    const row = await userRow(IDS.W1);
    expect(row).toMatchObject({ is_active: false, deleted_at: expect.any(Date), deletion_requested_at: expect.any(Date), anonymised_at: null });
    expect(row.phone).toBe(PHONES.W1);
    expect((await as('worker').get('/api/workers/profile')).status).toBe(401);
    expect((await as('employer').get('/api/workers/profile')).status).toBe(403);
    expect((await anonymous().get('/api/auth/me').set('Authorization', `Bearer ${signAccess(IDS.W1, 'worker')}`)).status).toBe(401);
  });

  it('hides a deleted employer’s jobs', async () => {
    await as('employer').post('/api/account/delete-request');
    expect((await anonymous().get(`/api/jobs/${IDS.J1}`)).status).toBe(404);
  });

  it('is not available to admins', async () => {
    expect((await as('admin').post('/api/account/delete-request')).status).toBe(403);
  });
});

describe('anonymisation after the grace period', () => {
  it('erases personal data after 30 days and keeps payments, ledger and reports', async () => {
    await db.insertInto('credit_ledger').values({ employer_id: IDS.E1, delta: 5, balance_after: 5, reason: 'admin_grant', ref_id: 'keep-me' }).execute();
    await db.insertInto('reports').values({ reporter_id: IDS.E1, reported_user_id: IDS.W2, reason: 'spam', description: 'kept as evidence' }).execute();
    const transactionsBefore = await db.selectFrom('credit_transactions').select('id').where('employer_id', '=', IDS.E1).execute();
    await as('employer').post('/api/account/delete-request');
    await db.updateTable('users').set({ deletion_requested_at: daysAgo(31) }).where('id', '=', IDS.E1).execute();

    expect(await anonymiseDueAccounts(db, new Date())).toBe(1);

    const user = await userRow(IDS.E1);
    expect(user.phone).not.toBe(PHONES.E1);
    expect(user).toMatchObject({ email: null, anonymised_at: expect.any(Date) });
    const profile = await db.selectFrom('employer_profiles').selectAll().where('user_id', '=', IDS.E1).executeTakeFirstOrThrow();
    expect(profile).toMatchObject({ business_name: 'Deleted business', gst_number: null, pan_number: null, contact_phone: null, address: null });
    expect(await db.selectFrom('jobs').select(['contact_phone', 'contact_email']).where('employer_id', '=', IDS.E1).execute()).toSatisfy(
      (rows: { contact_phone: string | null; contact_email: string | null }[]) => rows.every(r => r.contact_phone === null && r.contact_email === null),
    );
    expect(await db.selectFrom('notifications').select('id').where('user_id', '=', IDS.E1).execute()).toEqual([]);
    expect(await db.selectFrom('credit_ledger').select('ref_id').where('employer_id', '=', IDS.E1).execute()).toContainEqual({ ref_id: 'keep-me' });
    expect((await db.selectFrom('credit_transactions').select('id').where('employer_id', '=', IDS.E1).execute()).length).toBe(transactionsBefore.length);
    expect(await db.selectFrom('reports').select('id').where('description', '=', 'kept as evidence').execute()).toHaveLength(1);
  });

  it('erases a worker’s profile and leaves a freed phone number', async () => {
    await as('worker').post('/api/account/delete-request');
    await db.updateTable('users').set({ deletion_requested_at: daysAgo(40) }).where('id', '=', IDS.W1).execute();
    await anonymiseDueAccounts(db, new Date());
    const profile = await db.selectFrom('worker_profiles').selectAll().where('user_id', '=', IDS.W1).executeTakeFirstOrThrow();
    expect(profile).toMatchObject({ full_name: 'Deleted user', aadhaar_front_url: null, aadhaar_last4: null, photo_url: null, bio: null, contact_phone: null });
    const applications = await db.selectFrom('applications').select('cover_letter').where('worker_id', '=', IDS.W1).execute();
    expect(applications.every(a => a.cover_letter === null)).toBe(true);
    expect((await db.selectFrom('users').select('id').where('phone', '=', PHONES.W1).execute())).toEqual([]);
  });

  it('leaves accounts inside the grace period, and finished ones, alone', async () => {
    await as('worker').post('/api/account/delete-request');
    expect(await anonymiseDueAccounts(db, new Date())).toBe(0);
    expect((await userRow(IDS.W1)).phone).toBe(PHONES.W1);
    await db.updateTable('users').set({ deletion_requested_at: daysAgo(31) }).where('id', '=', IDS.W1).execute();
    expect(await anonymiseDueAccounts(db, new Date())).toBe(1);
    expect(await anonymiseDueAccounts(db, new Date())).toBe(0);
  });

  it('erases an account an admin deleted, on the same clock', async () => {
    await as('admin').delete(`/api/admin/users/${IDS.W2}`).send({ confirm: IDS.W2 });
    expect((await userRow(IDS.W2)).deletion_requested_at).not.toBeNull();
  });
});

describe('re-consent', () => {
  it('asks users on an older terms version to accept again', async () => {
    await db.updateTable('users').set({ terms_version: '2025-01' }).where('id', '=', IDS.W1).execute();
    expect((await as('worker').get('/api/account/consent')).body.data).toMatchObject({ needs_reconsent: true, current_version: '2026-12-draft', accepted_version: '2025-01' });
  });

  it('records the acceptance with a server timestamp and the WhatsApp choice', async () => {
    const res = await as('worker').post('/api/account/consent').send({ terms_version: '2026-12-draft', whatsapp_opt_in: true });
    expect(res.body.data).toMatchObject({ needs_reconsent: false, whatsapp_opt_in: true });
    expect(await userRow(IDS.W1)).toMatchObject({ terms_version: '2026-12-draft', terms_accepted_at: expect.any(Date), whatsapp_opt_in_at: expect.any(Date) });
  });

  it('keeps the WhatsApp choice when it is not sent, and refuses a version that is not current', async () => {
    await db.updateTable('users').set({ whatsapp_opt_in: true }).where('id', '=', IDS.W1).execute();
    await as('worker').post('/api/account/consent').send({ terms_version: '2026-12-draft' });
    expect((await userRow(IDS.W1)).whatsapp_opt_in).toBe(true);
    expect((await as('worker').post('/api/account/consent').send({ terms_version: '1999' })).status).toBe(400);
  });
});

describe('PUT /api/account/language', () => {
  it('saves the language messages are sent in', async () => {
    const res = await as('worker').put('/api/account/language').send({ language: 'hi' });
    expect(res.status).toBe(200);
    expect((await userRow(IDS.W1)).language).toBe('hi');
  });

  it('accepts only the languages the app ships', async () => {
    expect((await as('worker').put('/api/account/language').send({ language: 'fr' })).status).toBe(400);
    expect((await userRow(IDS.W1)).language).toBe('en');
  });
});
