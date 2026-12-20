import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { anonymous, as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, signAccess, signRefresh } from '../../../test/helpers/fixtures';

useSeededDatabase();

const refresh = (token: string) => anonymous().post('/api/firebase-auth/refresh-token').send({ refreshToken: token });
const logout = (userId: string, role: string) => anonymous().post('/api/auth/logout').set({ Authorization: `Bearer ${signAccess(userId, role)}` });
const versionOf = async (userId: string) =>
  (await db.selectFrom('users').select('token_version').where('id', '=', userId).executeTakeFirstOrThrow()).token_version;

describe('#15: sessions can be ended', () => {
  it('POST /api/auth/logout answers 204 and the refresh token it was paired with stops working', async () => {
    const before = signRefresh(IDS.W1, 'worker');
    expect((await refresh(before)).status).toBe(200);
    const res = await logout(IDS.W1, 'worker');
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect((await refresh(before)).status).toBe(401);
  });

  it('logout needs a signed-in caller', async () => {
    expect((await anonymous().post('/api/auth/logout')).status).toBe(401);
  });

  it('puts the version in both tokens, and a refreshed pair keeps working until the next logout', async () => {
    const first = await refresh(signRefresh(IDS.W1, 'worker'));
    const { accessToken, refreshToken } = first.body.data;
    expect(jwt.decode(accessToken)).toMatchObject({ tv: 0 });
    expect(jwt.decode(refreshToken)).toMatchObject({ tv: 0 });
    expect((await refresh(refreshToken)).status).toBe(200);
    await logout(IDS.W1, 'worker');
    expect((await refresh(refreshToken)).status).toBe(401);
    const fresh = await as('worker').get('/api/auth/me');
    expect(fresh.status).toBe(200); // access tokens live out their short TTL, by decision
  });

  it('a ban ends the session for good: an unban does not bring the old refresh token back', async () => {
    const old = signRefresh(IDS.W2, 'worker');
    expect((await as('admin').put(`/api/admin/users/${IDS.W2}/ban`).send({})).status).toBe(200);
    expect((await as('admin').put(`/api/admin/users/${IDS.W2}/unban`).send({})).status).toBe(200);
    expect((await refresh(old)).status).toBe(401);
    expect(await versionOf(IDS.W2)).toBe(1);
  });

  it('deleting the account bumps it, so a stolen refresh token is useless even after the owner restores', async () => {
    const old = signRefresh(IDS.W1, 'worker');
    expect((await as('worker').post('/api/account/delete-request')).status).toBe(200);
    await db.updateTable('users').set({ deleted_at: null, deleted_by: null, deletion_requested_at: null, is_active: true }).where('id', '=', IDS.W1).execute();
    expect((await refresh(old)).status).toBe(401);
  });

  it('an admin removal bumps it', async () => {
    const res = await as('admin').delete(`/api/admin/users/${IDS.W2}`).send({ confirm: IDS.W2 });
    expect(res.status).toBe(200);
    expect(await versionOf(IDS.W2)).toBe(1);
  });
});
