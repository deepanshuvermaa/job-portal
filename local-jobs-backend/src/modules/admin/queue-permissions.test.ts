import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { ROLE_PERMISSIONS } from './permissions';

useSeededDatabase();

const decide = (who: Awaited<ReturnType<typeof asAdminRole>>, queue: string, id: string) =>
  who.post(`/api/admin/queues/${queue}/decisions`).send({ decision: 'approve', ids: [id] });

const pending = async () => {
  await db.updateTable('worker_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.W1).execute();
  await db.updateTable('employer_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.E2).execute();
};

describe('queue decisions need the permission of the thing decided (A-01)', () => {
  it('refuses support on every queue but reports, and changes nothing', async () => {
    await pending();
    const support = await asAdminRole('support');
    expect((await decide(support, 'employer_verification', IDS.E2)).status).toBe(403);
    expect((await decide(support, 'worker_id_check', IDS.W1)).status).toBe(403);
    expect((await decide(support, 'flagged_jobs', IDS.J2)).status).toBe(403);
    const employer = await db.selectFrom('employer_profiles').select('verification_status').where('user_id', '=', IDS.E2).executeTakeFirstOrThrow();
    const job = await db.selectFrom('jobs').select('status').where('id', '=', IDS.J2).executeTakeFirstOrThrow();
    expect([employer.verification_status, job.status]).toEqual(['pending', 'draft']);
    expect(await db.selectFrom('admin_logs').select('id').execute()).toEqual([]);

    const reports = await decide(support, 'reports', IDS.R1);
    expect([reports.status, reports.body.data.decided]).toEqual([200, [IDS.R1]]);
  });

  it('lets a moderator decide verification and jobs', async () => {
    await pending();
    const moderator = await asAdminRole('moderator');
    expect((await decide(moderator, 'employer_verification', IDS.E2)).status).toBe(200);
    expect((await decide(moderator, 'worker_id_check', IDS.W1)).status).toBe(200);
    expect((await decide(moderator, 'flagged_jobs', IDS.J2)).body.data.decided).toEqual([IDS.J2]);
  });

  it('tells the console what each role may do', async () => {
    for (const role of ['support', 'moderator', 'super_admin'] as const) {
      const who = await asAdminRole(role);
      const me = await who.get('/api/admin/me');
      expect(me.body.data).toEqual({ role, permissions: [...ROLE_PERMISSIONS[role]] });
    }
  });
});
