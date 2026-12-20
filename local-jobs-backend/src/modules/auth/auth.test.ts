import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, PHONES, signAccess, signRefresh } from '../../../test/helpers/fixtures';
import { firebaseToken } from '../../../test/helpers/mocks';

useSeededDatabase();

const consent = { terms_accepted: true, terms_version: '2026-12-draft' };
const NEW_PHONE = '9111111111';
const verify = (body: object) => anonymous().post('/api/firebase-auth/verify').send(body);
const userByPhone = (phone: string) =>
  db.selectFrom('users').selectAll().where('phone', '=', phone).executeTakeFirst();

describe('POST /api/firebase-auth/verify', () => {
  it('returns isNewUser for an unknown phone without a role and creates no row (S3)', async () => {
    const res = await verify({ firebaseToken: firebaseToken('fb-new', NEW_PHONE) });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ isNewUser: true, phone: NEW_PHONE });
    expect(await userByPhone(NEW_PHONE)).toBeUndefined();
  });

  it('refuses role "admin" (§3.2 #1)', async () => {
    const res = await verify({ firebaseToken: firebaseToken('fb-new', NEW_PHONE), role: 'admin' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(await userByPhone(NEW_PHONE)).toBeUndefined();
  });

  it('creates a worker with an empty profile when a role is chosen', async () => {
    const res = await verify({ firebaseToken: firebaseToken('fb-new', NEW_PHONE), role: 'worker' });
    expect(res.status).toBe(200);
    expect(res.body.data.isNewUser).toBe(true);
    expect(res.body.data.user).toMatchObject({ id: 'fb-new', phone: NEW_PHONE, role: 'worker' });
    const profile = await db.selectFrom('worker_profiles').select('verification_status').where('user_id', '=', 'fb-new').executeTakeFirst();
    expect(profile?.verification_status).toBe('pending');
  });

  it('logs an existing user in with their stored role, ignoring the requested one', async () => {
    const res = await verify({ firebaseToken: firebaseToken('any-uid', PHONES.W1), role: 'employer' });
    expect(res.body.data.user.role).toBe('worker');
    expect(jwt.decode(res.body.data.tokens.accessToken)).toMatchObject({ userId: IDS.W1, role: 'worker' });
  });

  it('logs a DB admin in through phone OTP; there is no shared admin password (§3.2 #2)', async () => {
    const res = await verify({ firebaseToken: firebaseToken('any-uid', PHONES.A1) });
    expect(res.status).toBe(200);
    const token = res.body.data.tokens.accessToken;
    expect(jwt.decode(token)).toMatchObject({ userId: IDS.A1, role: 'admin' });
    const me = await anonymous().get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.body.data).toMatchObject({ id: IDS.A1, role: 'admin', phone: PHONES.A1 });
  });

  it('refuses a banned account with ACCOUNT_SUSPENDED and a removed one with ACCOUNT_DELETED (A-16)', async () => {
    const banned = await verify({ firebaseToken: firebaseToken('any-uid', PHONES.BANNED) });
    expect([banned.status, banned.body.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);
    const removed = await verify({ firebaseToken: firebaseToken('any-uid', PHONES.DELETED) });
    expect([removed.status, removed.body.code]).toEqual([403, 'ACCOUNT_DELETED']);
  });

  it('rejects an invalid Firebase token with 401', async () => {
    const res = await verify({ firebaseToken: 'not-a-firebase-token' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('issues a 15-minute access token and a 30-day refresh token (§3.2 #14)', async () => {
    const res = await verify({ firebaseToken: firebaseToken('any-uid', PHONES.W1) });
    const access = jwt.decode(res.body.data.tokens.accessToken) as { iat: number; exp: number };
    const refresh = jwt.decode(res.body.data.tokens.refreshToken) as { iat: number; exp: number };
    expect(access.exp - access.iat).toBe(15 * 60);
    expect(refresh.exp - refresh.iat).toBe(30 * 24 * 3600);
  });
});

describe('POST /api/firebase-auth/register/*', () => {
  it('registers a worker, records consent with server timestamps (A11) and ignores forbidden fields', async () => {
    const res = await anonymous()
      .post('/api/firebase-auth/register/worker')
      .send({
        firebaseToken: firebaseToken('fb-new', NEW_PHONE),
        ...consent,
        whatsapp_opt_in: true,
        terms_accepted_at: '2000-01-01T00:00:00Z',
        full_name: 'New Worker',
        address: '1 Station Road',
        city: 'Indore',
        verification_status: 'approved',
        average_rating: 5,
        role: 'admin',
      });
    expect(res.status).toBe(201);
    const user = await userByPhone(NEW_PHONE);
    expect(user).toMatchObject({ role: 'worker', terms_version: '2026-12-draft', whatsapp_opt_in: true });
    expect(user?.terms_accepted_at?.getFullYear()).toBeGreaterThan(2020);
    expect(user?.whatsapp_opt_in_at).not.toBeNull();
    const profile = await db.selectFrom('worker_profiles').selectAll().where('user_id', '=', 'fb-new').executeTakeFirstOrThrow();
    expect(profile).toMatchObject({ full_name: 'New Worker', address: '1 Station Road', verification_status: 'pending' });
    expect(Number(profile.average_rating ?? 0)).toBe(0);
  });

  it('requires terms_accepted to be true (A11)', async () => {
    const res = await anonymous()
      .post('/api/firebase-auth/register/worker')
      .send({ firebaseToken: firebaseToken('fb-new', NEW_PHONE), terms_accepted: false, terms_version: 'v', full_name: 'X' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('defaults WhatsApp opt-in to false with no opt-in timestamp', async () => {
    await anonymous()
      .post('/api/firebase-auth/register/employer')
      .send({ firebaseToken: firebaseToken('fb-new', NEW_PHONE), ...consent, business_name: 'Shop' });
    const user = await userByPhone(NEW_PHONE);
    expect(user).toMatchObject({ whatsapp_opt_in: false, whatsapp_opt_in_at: null });
  });

  it('refuses to give an existing worker an employer token: 409 CONFLICT (§3.2 #1)', async () => {
    const res = await anonymous()
      .post('/api/firebase-auth/register/employer')
      .send({ firebaseToken: firebaseToken('any', PHONES.W1), ...consent, business_name: 'Sneaky Co' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CONFLICT');
    expect(await db.selectFrom('employer_profiles').select('id').where('user_id', '=', IDS.W1).executeTakeFirst()).toBeUndefined();
  });

  it('refuses to turn an admin into a worker: 409 CONFLICT', async () => {
    const res = await anonymous()
      .post('/api/firebase-auth/register/worker')
      .send({ firebaseToken: firebaseToken('any', PHONES.A1), ...consent, full_name: 'Admin' });
    expect(res.status).toBe(409);
  });

  it('accepts the business types S3 sends with an optional city', async () => {
    for (const [i, business_type] of ['company', 'contractor', 'other'].entries()) {
      const phone = `911111112${i}`;
      const res = await anonymous()
        .post('/api/firebase-auth/register/employer')
        .send({ firebaseToken: firebaseToken(`fb-${i}`, phone), ...consent, business_name: 'Shop', business_type, industry: 'retail' });
      expect(res.status).toBe(201);
    }
  });

  it('updates an existing worker profile on a repeat registration (200)', async () => {
    const res = await anonymous()
      .post('/api/firebase-auth/register/worker')
      .send({ firebaseToken: firebaseToken('any', PHONES.W1), ...consent, full_name: 'Ravi K' });
    expect(res.status).toBe(200);
    const profile = await db.selectFrom('worker_profiles').select(['full_name', 'verification_status']).where('user_id', '=', IDS.W1).executeTakeFirst();
    expect(profile).toEqual({ full_name: 'Ravi K', verification_status: 'approved' });
  });
});

describe('POST /api/firebase-auth/refresh-token', () => {
  const refresh = (token: string) => anonymous().post('/api/firebase-auth/refresh-token').send({ refreshToken: token });

  it('rotates both tokens', async () => {
    const res = await refresh(signRefresh(IDS.W1, 'worker'));
    expect(res.status).toBe(200);
    expect(jwt.decode(res.body.data.accessToken)).toMatchObject({ userId: IDS.W1, role: 'worker' });
  });

  it('refuses a suspended account with 401 ACCOUNT_SUSPENDED (A7)', async () => {
    const res = await refresh(signRefresh(IDS.BANNED, 'worker'));
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('refuses a deleted account and an access token used as a refresh token', async () => {
    expect((await refresh(signRefresh(IDS.DELETED, 'worker'))).status).toBe(401);
    expect((await refresh(signAccess(IDS.W1, 'worker'))).status).toBe(401);
  });

  it('takes the role from the database, not the old token', async () => {
    const res = await refresh(signRefresh(IDS.W1, 'admin'));
    expect(jwt.decode(res.body.data.accessToken)).toMatchObject({ role: 'worker' });
  });
});

describe('GET /api/auth/me', () => {
  it('returns the caller from the database without internal fields', async () => {
    const res = await as('worker').get('/api/auth/me');
    expect(res.body.data).toMatchObject({ id: IDS.W1, role: 'worker' });
    expect(res.body.data).not.toHaveProperty('deleted_at');
  });
});
