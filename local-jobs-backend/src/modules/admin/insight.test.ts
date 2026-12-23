import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, PHONES } from '../../../test/helpers/fixtures';
import { phoneDigitsOf } from './insight.repository';

useSeededDatabase();

const search = async (q: string, extra = '') => (await as('admin').get(`/api/admin/users?q=${encodeURIComponent(q)}${extra}`)).body.data?.map((u: { id: string }) => u.id) ?? [];

describe('user search (A-15)', () => {
  it('refuses a query shorter than 2 characters', async () => {
    const res = await as('admin').get('/api/admin/users?q=r');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('at least 2 characters');
    expect((await as('admin').get('/api/admin/users?q=%25')).status).toBe(400);
  });

  it('lists recent users without a query', async () => {
    expect((await as('admin').get('/api/admin/users')).body.data.length).toBeGreaterThan(3);
    expect((await as('admin').get('/api/admin/users?q=')).status).toBe(200);
  });

  it('lists only workers, employers or admins when asked, with or without a search', async () => {
    const roles = async (query: string) => ((await as('admin').get(`/api/admin/users?${query}`)).body.data as { role: string }[]).map(u => u.role);
    expect(new Set(await roles('role=employer'))).toEqual(new Set(['employer']));
    expect(new Set(await roles('role=worker'))).toEqual(new Set(['worker']));
    expect(await search('900', '&role=admin')).toEqual([IDS.A1]);
    expect((await as('admin').get('/api/admin/users?role=owner')).status).toBe(400);
  });

  it('takes % _ and \\ literally instead of as wildcards', async () => {
    expect(await search('%%')).toEqual([]);
    expect(await search('__')).toEqual([]);
    expect(await search('\\\\')).toEqual([]);
    await db.updateTable('worker_profiles').set({ full_name: '100% Ravi_Kumar' }).where('user_id', '=', IDS.W2).execute();
    expect(await search('100% Ravi_')).toEqual([IDS.W2]);
  });

  it.each(['9000000001', '90000 00001', '90000-00001', '+919000000001', '+91 90000 00001', '919000000001', '09000000001', '0000001', '00000 000'])(
    'finds a worker by the phone written as %s',
    async q => {
      expect(await search(q)).toContain(IDS.W1);
    },
  );

  it('searches Hindi names of two characters', async () => {
    await db.updateTable('worker_profiles').set({ full_name: 'रवि कुमार' }).where('user_id', '=', IDS.W1).execute();
    expect(await search('रव')).toEqual([IDS.W1]);
  });

  it('reads a term as a phone only when it is mostly digits', () => {
    expect(phoneDigitsOf('+91 98765-43210')).toBe('9876543210');
    expect(phoneDigitsOf('0 98765 43210')).toBe('9876543210');
    expect(phoneDigitsOf('9876')).toBe('9876');
    expect(phoneDigitsOf('ravi 9')).toBeNull();
    expect(phoneDigitsOf('ravi')).toBeNull();
  });
});

describe('deleted accounts (A-19)', () => {
  it('hides them unless the admin asks for them', async () => {
    expect(await search(PHONES.DELETED)).toEqual([]);
    expect(await search(PHONES.DELETED, '&include_deleted=true')).toEqual([IDS.DELETED]);
    expect((await as('admin').get('/api/admin/users')).body.data.map((u: { id: string }) => u.id)).not.toContain(IDS.DELETED);
  });
});

describe('the audit trail says who and what (A-20)', () => {
  it('records the reason and the status change of a ban, an unban and a delete', async () => {
    await as('admin').put(`/api/admin/users/${IDS.W2}/ban`).send({ reason: 'Abusive messages' });
    await as('admin').put(`/api/admin/users/${IDS.W2}/unban`);
    await as('admin').delete(`/api/admin/users/${IDS.W1}`).send({ confirm: IDS.W1, reason: 'Duplicate account' });
    const logs = await db.selectFrom('admin_logs').select(['action', 'details']).orderBy('created_at').execute();
    expect(logs).toEqual([
      { action: 'ban_user', details: { from: 'active', to: 'banned', reason: 'Abusive messages' } },
      { action: 'unban_user', details: { from: 'banned', to: 'active', reason: null } },
      { action: 'delete_user', details: { from: 'active', to: 'deleted', reason: 'Duplicate account' } },
    ]);
  });

  it('joins the names of the actor and the target, whether a person or a job', async () => {
    await as('admin').put(`/api/admin/users/${IDS.W2}/ban`);
    await as('admin').put(`/api/admin/jobs/${IDS.J2}/approve`);
    const rows = (await as('admin').get('/api/admin/audit-logs')).body.data;
    const ban = rows.find((r: { action: string }) => r.action === 'ban_user');
    const approve = rows.find((r: { action: string }) => r.action === 'approve_job');
    expect(ban).toMatchObject({ actor_name: PHONES.A1, target_name: 'Sita Devi', target_id: IDS.W2 });
    expect(approve).toMatchObject({ target_name: 'Warehouse Helper' });
  });
});
