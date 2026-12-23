import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../app';
import { asAdminRole } from '../../../test/helpers/admin';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, PHONES } from '../../../test/helpers/fixtures';
import { firebaseToken } from '../../../test/helpers/mocks';

useSeededDatabase();

const PHONE = '9000000201';
const PASSWORD = 'chai-stall-42';
const job = { title: 'Tea stall helper', description: 'Serve tea and clean the counter', job_type: 'helper', employment_type: 'full-time', city: 'Pune' };
const employer = { phone: PHONE, contact_person: 'Ramesh Patil', business_name: 'Patil Tea Stall', email: 'Ramesh@Example.com', city: 'Pune', password: PASSWORD };
const body = (overrides: Record<string, unknown> = {}) => ({ employer, job, consent: true, ...overrides });
const audits = (action: string) => db.selectFrom('admin_logs').select(['target_id', 'details']).where('action', '=', action).execute();
const signIn = (phone: string, password: string) => anonymous().post('/api/auth/password/login').send({ phone, password });
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('an admin posting a job for an employer who will not fill the form', () => {
  it('opens their account with the Firebase id for that number, posts a live job and lets them sign in with the temporary password', async () => {
    const res = await as('admin').post('/api/admin/jobs').send(body());
    expect(res.status).toBe(201);
    const employerId = `fb-${PHONE}`;
    expect(res.body.data.employer).toEqual({ id: employerId, created: true, password_set: true });

    const user = await db.selectFrom('users').select(['role', 'email', 'terms_accepted_at']).where('id', '=', employerId).executeTakeFirstOrThrow();
    expect(user).toEqual({ role: 'employer', email: 'ramesh@example.com', terms_accepted_at: null });
    const profile = await db.selectFrom('employer_profiles').select(['business_name', 'contact_person', 'contact_phone', 'verification_status']).where('user_id', '=', employerId).executeTakeFirstOrThrow();
    expect(profile).toEqual({ business_name: 'Patil Tea Stall', contact_person: 'Ramesh Patil', contact_phone: PHONE, verification_status: 'pending' });
    const posted = await db.selectFrom('jobs').select(['employer_id', 'status', 'contact_phone']).where('id', '=', res.body.data.job.id).executeTakeFirstOrThrow();
    expect(posted).toEqual({ employer_id: employerId, status: 'open', contact_phone: PHONE });

    // Both steps are audited, and the password is in neither row.
    expect(await audits('create_employer_account')).toEqual([{ target_id: employerId, details: { for: 'assisted_posting', password_set: true, email_set: true } }]);
    expect(await audits('post_job_for_employer')).toEqual([{ target_id: res.body.data.job.id, details: { employer_id: employerId, consent: true } }]);
    const saved = await db.selectFrom('user_passwords').select(['hash', 'temporary', 'set_by']).where('user_id', '=', employerId).executeTakeFirstOrThrow();
    expect(saved).toMatchObject({ temporary: true, set_by: IDS.A1 });
    expect(saved.hash).not.toContain(PASSWORD);

    const login = await signIn(PHONE, PASSWORD);
    expect(login.status).toBe(200);
    expect(login.body.data).toMatchObject({ mustChangePassword: true, user: { id: employerId, role: 'employer' } });
    const mine = await request(app).get('/api/employers/jobs').set(bearer(login.body.data.tokens.accessToken));
    expect(mine.body.data.map((j: { id: string }) => j.id)).toEqual([res.body.data.job.id]);

    // Picking their own password ends every other session, the admin-set one stops working, and this device carries on.
    const changed = await request(app).put('/api/auth/password').set(bearer(login.body.data.tokens.accessToken)).send({ current_password: PASSWORD, new_password: 'my-own-secret' });
    expect(changed.status).toBe(200);
    expect((await anonymous().post('/api/firebase-auth/refresh-token').send({ refreshToken: login.body.data.tokens.refreshToken })).status).toBe(401);
    expect((await anonymous().post('/api/firebase-auth/refresh-token').send({ refreshToken: changed.body.data.tokens.refreshToken })).status).toBe(200);
    expect((await signIn(PHONE, PASSWORD)).status).toBe(401);
    expect((await signIn(PHONE, 'my-own-secret')).body.data.mustChangePassword).toBe(false);
  });

  it('adds the job to an existing employer without touching their profile or giving them a password', async () => {
    const res = await as('admin').post('/api/admin/jobs').send(body({ employer: { ...employer, phone: PHONES.E1, business_name: 'Someone else' } }));
    expect(res.status).toBe(201);
    expect(res.body.data.employer).toEqual({ id: IDS.E1, created: false, password_set: false });
    const profile = await db.selectFrom('employer_profiles').select('business_name').where('user_id', '=', IDS.E1).executeTakeFirstOrThrow();
    expect(profile.business_name).not.toBe('Someone else');
    expect(await db.selectFrom('user_passwords').select('user_id').where('user_id', '=', IDS.E1).execute()).toEqual([]);
    expect(await audits('create_employer_account')).toEqual([]);
  });

  it("refuses a worker's number, a taken email and a listing the employer did not agree to", async () => {
    const worker = await as('admin').post('/api/admin/jobs').send(body({ employer: { ...employer, phone: PHONES.W1 } }));
    expect(worker.status).toBe(409);
    await db.updateTable('users').set({ email: 'ramesh@example.com' }).where('id', '=', IDS.E2).execute();
    expect((await as('admin').post('/api/admin/jobs').send(body())).status).toBe(409);
    expect((await as('admin').post('/api/admin/jobs').send(body({ consent: false }))).status).toBe(400);
    expect(await db.selectFrom('users').select('id').where('phone', '=', PHONE).execute()).toEqual([]);
  });

  it('is a job-moderation action: a moderator may post for an employer, support may not', async () => {
    expect((await (await asAdminRole('support')).post('/api/admin/jobs').send(body())).status).toBe(403);
    expect((await (await asAdminRole('moderator')).post('/api/admin/jobs').send(body())).status).toBe(201);
  });
});

describe('password sign-in', () => {
  const givePassword = async (userId: string) => {
    const res = await as('admin').put(`/api/admin/users/${userId}/password`).send({ password: PASSWORD, reason: 'Could not get the OTP' });
    expect(res.status).toBe(200);
  };

  it('answers an unknown number, a number without a password and a wrong password the same way', async () => {
    await givePassword(IDS.W1);
    for (const [phone, password] of [['9000000299', PASSWORD], [PHONES.W2, PASSWORD], [PHONES.W1, 'wrong-password']]) {
      const res = await signIn(phone!, password!);
      expect([res.status, res.body.code]).toEqual([401, 'WRONG_PASSWORD']);
    }
  });

  it('locks after five wrong passwords in a row, even against the right one', async () => {
    await givePassword(IDS.W1);
    for (let i = 0; i < 5; i++) expect((await signIn(PHONES.W1, 'wrong-password')).status).toBe(401);
    const locked = await signIn(PHONES.W1, PASSWORD);
    expect([locked.status, locked.body.code]).toEqual([429, 'PASSWORD_LOCKED']);
  });

  it('stops a temporary password working once its week is over', async () => {
    await givePassword(IDS.W1);
    await db.updateTable('user_passwords').set({ set_at: new Date(Date.now() - 8 * 86_400_000) }).where('user_id', '=', IDS.W1).execute();
    expect((await signIn(PHONES.W1, PASSWORD)).body.code).toBe('PASSWORD_EXPIRED');
  });

  it('never signs in an admin account or a banned one with a password', async () => {
    await givePassword(IDS.W1);
    const { hash: saved } = await db.selectFrom('user_passwords').select('hash').where('user_id', '=', IDS.W1).executeTakeFirstOrThrow();
    await db.insertInto('user_passwords').values({ user_id: IDS.A1, hash: saved, set_by: IDS.A1 }).execute();
    expect((await signIn(PHONES.A1, PASSWORD)).body.code).toBe('WRONG_PASSWORD');
    await db.insertInto('user_passwords').values({ user_id: IDS.BANNED, hash: saved, set_by: IDS.A1 }).execute();
    expect((await signIn(PHONES.BANNED, PASSWORD)).body.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('asks for the current password before changing one, without signing the person out', async () => {
    await givePassword(IDS.W1);
    expect((await as('worker').get('/api/auth/me')).body.data).toMatchObject({ has_password: true, needs_current_password: true });
    const res = await as('worker').put('/api/auth/password').send({ current_password: 'not-it', new_password: 'another-secret' });
    expect([res.status, res.body.code]).toEqual([400, 'WRONG_PASSWORD']);
    expect((await as('worker').put('/api/auth/password').send({ current_password: PASSWORD, new_password: `pw${PHONES.W1}` })).status).toBe(400);
  });

  it('lets a session that began with an OTP replace a forgotten password, through a refresh, but not a password session', async () => {
    await givePassword(IDS.W1);
    const byPassword = await signIn(PHONES.W1, PASSWORD);
    expect((await request(app).put('/api/auth/password').set(bearer(byPassword.body.data.tokens.accessToken)).send({ new_password: 'brand-new-one' })).status).toBe(400);

    const byOtp = await anonymous().post('/api/firebase-auth/verify').send({ firebaseToken: firebaseToken(IDS.W1, PHONES.W1) });
    const refreshed = await anonymous().post('/api/firebase-auth/refresh-token').send({ refreshToken: byOtp.body.data.tokens.refreshToken });
    const status = await request(app).get('/api/auth/me').set(bearer(refreshed.body.data.accessToken));
    expect(status.body.data).toMatchObject({ has_password: true, needs_current_password: false });
    const reset = await request(app).put('/api/auth/password').set(bearer(refreshed.body.data.accessToken)).send({ new_password: 'brand-new-one' });
    expect(reset.status).toBe(200);
    expect((await signIn(PHONES.W1, 'brand-new-one')).body.data.mustChangePassword).toBe(false);
  });

  it('lets someone signed in with an OTP set a first password without a current one', async () => {
    expect((await as('worker').get('/api/auth/me')).body.data.has_password).toBe(false);
    expect((await as('worker').put('/api/auth/password').send({ new_password: 'first-password' })).status).toBe(200);
    expect((await as('worker').get('/api/auth/me')).body.data.has_password).toBe(true);
    expect((await signIn(PHONES.W1, 'first-password')).body.data.mustChangePassword).toBe(false);
  });
});

describe('admin password and session actions on one person', () => {
  it('leaves setting a password to the owner-level role, ends the sessions and never logs the password', async () => {
    const moderator = await asAdminRole('moderator');
    expect((await moderator.put(`/api/admin/users/${IDS.W1}/password`).send({ password: PASSWORD })).status).toBe(403);
    const before = await db.selectFrom('users').select('token_version').where('id', '=', IDS.W1).executeTakeFirstOrThrow();
    expect((await as('admin').put(`/api/admin/users/${IDS.W1}/password`).send({ password: PASSWORD })).status).toBe(200);
    const after = await db.selectFrom('users').select('token_version').where('id', '=', IDS.W1).executeTakeFirstOrThrow();
    expect(after.token_version).toBe(before.token_version + 1);
    expect(JSON.stringify(await audits('set_temporary_password'))).not.toContain(PASSWORD);
    expect((await as('admin').put(`/api/admin/users/${IDS.A1}/password`).send({ password: PASSWORD })).status).toBe(404);
  });

  it('signs a person out on every device', async () => {
    const moderator = await asAdminRole('moderator');
    expect((await moderator.post(`/api/admin/users/${IDS.E1}/sessions/revoke`).send({ reason: 'Lost phone' })).status).toBe(200);
    expect(await audits('sign_out_everywhere')).toEqual([{ target_id: IDS.E1, details: { reason: 'Lost phone' } }]);
    expect((await (await asAdminRole('support')).post(`/api/admin/users/${IDS.E1}/sessions/revoke`).send({})).status).toBe(403);
  });
});
