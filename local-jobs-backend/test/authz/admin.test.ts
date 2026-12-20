/**
 * Authorization for the W2-D admin console: who may call each route, and what each admin role may do.
 */
import { describe, expect, it } from 'vitest';
import { IDS } from '../helpers/fixtures';
import { asAdminRole } from '../helpers/admin';
import { as, db } from '../helpers/db-test';
import { runAuthzMatrix, ADMIN_ONLY, AUTHED, type RouteCase } from '../helpers/authz';

const ROUTES: RouteCase[] = [
  { method: 'get', path: '/api/admin/me', expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/queues', expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/queues/employer_verification', expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/queues/reports', expect: ADMIN_ONLY },
  { method: 'post', path: '/api/admin/queues/reports/decisions', body: { decision: 'approve', ids: [IDS.R1] }, expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/users?q=900', expect: ADMIN_ONLY },
  { method: 'get', path: `/api/admin/users/${IDS.W1}/360`, expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/audit-logs', expect: ADMIN_ONLY },
  { method: 'get', path: '/api/account/consent', expect: AUTHED },
  { method: 'post', path: '/api/account/export', expect: AUTHED },
  { method: 'put', path: '/api/account/language', body: { language: 'hi' }, expect: AUTHED },
];

runAuthzMatrix(ROUTES);

describe('admin roles', () => {
  it('tells the console what the role may do', async () => {
    const support = await asAdminRole('support');
    const { body } = await support.get('/api/admin/me');
    expect(body.data.role).toBe('support');
    expect(body.data.permissions).toContain('reports.handle');
    expect(body.data.permissions).not.toContain('users.delete');
  });

  it('lets support handle reports but not verify, moderate jobs, ban or read the audit log', async () => {
    const support = await asAdminRole('support');
    expect((await support.get('/api/admin/queues/reports')).status).toBe(200);
    expect((await support.get(`/api/admin/users/${IDS.W1}/360`)).status).toBe(200);
    expect((await support.put(`/api/admin/reports/${IDS.R1}`).send({ status: 'investigating' })).status).toBe(200);
    expect((await support.put(`/api/admin/workers/${IDS.W2}/verify`).send({ status: 'approved' })).status).toBe(403);
    expect((await support.put(`/api/admin/jobs/${IDS.J2}/approve`)).status).toBe(403);
    expect((await support.put(`/api/admin/users/${IDS.W2}/ban`)).status).toBe(403);
    expect((await support.get('/api/admin/audit-logs')).status).toBe(403);
  });

  it('lets a moderator decide content and ban, but not delete accounts', async () => {
    const moderator = await asAdminRole('moderator');
    expect((await moderator.put(`/api/admin/jobs/${IDS.J2}/approve`)).status).toBe(200);
    expect((await moderator.put(`/api/admin/users/${IDS.W2}/ban`)).status).toBe(200);
    expect((await moderator.get('/api/admin/audit-logs')).status).toBe(200);
    expect((await moderator.delete(`/api/admin/users/${IDS.W2}`).send({ confirm: IDS.W2 })).status).toBe(403);
  });

  it('lets only super_admin delete accounts', async () => {
    expect((await as('admin').delete(`/api/admin/users/${IDS.W2}`).send({ confirm: IDS.W2 })).status).toBe(200);
  });

  it('refuses an admin account that has no role row everything but the question of who it is', async () => {
    await db.deleteFrom('admin_roles').where('user_id', '=', IDS.A1).execute();
    expect((await as('admin').get('/api/admin/dashboard')).status).toBe(403);
    const me = await as('admin').get('/api/admin/me');
    expect([me.status, me.body.data]).toEqual([200, { role: null, permissions: [] }]);
  });
});
