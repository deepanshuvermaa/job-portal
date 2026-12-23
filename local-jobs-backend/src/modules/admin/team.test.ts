import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, PHONES } from '../../../test/helpers/fixtures';

useSeededDatabase();

const roleOf = async (userId: string) => (await db.selectFrom('admin_roles').select('role').where('user_id', '=', userId).executeTakeFirst())?.role ?? null;
const audits = (action: string) => db.selectFrom('admin_logs').select(['target_id', 'details']).where('action', '=', action).execute();

describe('the admin team', () => {
  it('is the owner role only', async () => {
    const moderator = await asAdminRole('moderator');
    expect((await moderator.get('/api/admin/team')).status).toBe(403);
    expect((await moderator.post('/api/admin/team').send({ phone: '9000000301', role: 'support' })).status).toBe(403);
  });

  it('opens a console account for a new number with the chosen role', async () => {
    const res = await as('admin').post('/api/admin/team').send({ phone: '9000000301', role: 'support' });
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ id: 'fb-9000000301', created: true });
    expect(await roleOf('fb-9000000301')).toBe('support');
    const team = (await as('admin').get('/api/admin/team')).body.data as { id: string; role: string }[];
    expect(team.find(m => m.id === 'fb-9000000301')?.role).toBe('support');
    expect(await audits('set_admin_role')).toEqual([{ target_id: 'fb-9000000301', details: { from: null, to: 'support' } }]);
  });

  it("refuses a worker's or employer's number", async () => {
    expect((await as('admin').post('/api/admin/team').send({ phone: PHONES.W1, role: 'support' })).status).toBe(409);
    expect((await as('admin').post('/api/admin/team').send({ phone: PHONES.E1, role: 'moderator' })).status).toBe(409);
  });

  it('changes a role, and removing access ends their sessions at once', async () => {
    const support = await asAdminRole('support');
    expect((await as('admin').put(`/api/admin/team/${support.id}`).send({ role: 'moderator' })).status).toBe(200);
    expect(await roleOf(support.id)).toBe('moderator');
    expect((await support.get('/api/admin/jobs/all')).status).toBe(200);

    expect((await as('admin').delete(`/api/admin/team/${support.id}`)).status).toBe(200);
    expect(await roleOf(support.id)).toBeNull();
    expect((await support.get('/api/admin/dashboard')).status).toBe(403);
    expect(await audits('remove_admin_role')).toEqual([{ target_id: support.id, details: { from: 'moderator', to: null } }]);
  });

  it('never lets an admin change or remove their own access', async () => {
    expect((await as('admin').put(`/api/admin/team/${IDS.A1}`).send({ role: 'support' })).status).toBe(403);
    expect((await as('admin').delete(`/api/admin/team/${IDS.A1}`)).status).toBe(403);
    expect(await roleOf(IDS.A1)).toBe('super_admin');
  });

  it('only manages admin accounts', async () => {
    expect((await as('admin').put(`/api/admin/team/${IDS.W1}`).send({ role: 'support' })).status).toBe(404);
  });
});
