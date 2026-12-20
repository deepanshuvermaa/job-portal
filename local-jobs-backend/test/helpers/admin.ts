/**
 * Extra admin accounts with a chosen admin role, for permission tests. The seeded admin is super_admin.
 */
import request from 'supertest';
import app from '../../src/app';
import type { AdminRole } from '../../src/modules/admin/permissions';
import { db } from '../../src/platform/db/db';
import { signAccess } from './fixtures';

const PHONES: Record<AdminRole, string> = { super_admin: '9000000101', moderator: '9000000102', support: '9000000103' };

export async function asAdminRole(role: AdminRole) {
  const id = `user-admin-${role}`;
  await db.insertInto('users').values({ id, phone: PHONES[role], role: 'admin' }).onConflict(oc => oc.doNothing()).execute();
  await db.insertInto('admin_roles').values({ user_id: id, role }).onConflict(oc => oc.column('user_id').doUpdateSet({ role })).execute();
  const headers = { Authorization: `Bearer ${signAccess(id, 'admin')}` };
  return {
    id,
    get: (path: string) => request(app).get(path).set(headers),
    post: (path: string) => request(app).post(path).set(headers),
    put: (path: string) => request(app).put(path).set(headers),
    delete: (path: string) => request(app).delete(path).set(headers),
  };
}
