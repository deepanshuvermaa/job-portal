import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { addJob, addWorker } from '../../../test/helpers/matching';

useSeededDatabase();

const REASON = { reason_code: 'policy_violation', note: 'Breaks the rules' };
const jobRow = (id: string) => db.selectFrom('jobs').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
const appRow = (id: string) => db.selectFrom('applications').select(['status', 'closed_reason']).where('id', '=', id).executeTakeFirstOrThrow();
const logs = (action: string) => db.selectFrom('admin_logs').select(['admin_id', 'target_id', 'target_type', 'details']).where('action', '=', action).execute();
const outbox = (userId: string, template: string) => db.selectFrom('notification_outbox').select('params').where('user_id', '=', userId).where('template', '=', template).execute();

describe('Job 360 page', () => {
  it('shows the job, its people and its history, with names and no phone of a worker', async () => {
    await as('admin').put(`/api/admin/jobs/${IDS.J1}/fill`).send({});
    await db.updateTable('jobs').set({ status: 'open' }).where('id', '=', IDS.J1).execute();
    const res = await as('admin').get(`/api/admin/jobs/${IDS.J1}/360`);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.job).toMatchObject({ id: IDS.J1, business_name: expect.any(String), employer_in_good_standing: true });
    expect(data.applications.map((a: { worker_name: string }) => a.worker_name)).toContain('Ravi Kumar');
    expect(data.interviews).toHaveLength(1);
    expect(data.history[0]).toMatchObject({ action: 'fill_job' });
    expect(JSON.stringify(data.applications) + JSON.stringify(data.matches)).not.toContain('9000000001');
  });

  it('is for moderators and super admins only, and 404s an unknown job', async () => {
    const support = await asAdminRole('support');
    const moderator = await asAdminRole('moderator');
    expect((await support.get(`/api/admin/jobs/${IDS.J1}/360`)).status).toBe(403);
    expect((await moderator.get(`/api/admin/jobs/${IDS.J1}/360`)).status).toBe(200);
    expect((await as('admin').get('/api/admin/jobs/nope/360')).status).toBe(404);
  });
});

describe('job actions', () => {
  it('closes a live job with a reason, closes its applications and tells the employer', async () => {
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/close`).send({})).status).toBe(400);
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/close`).send(REASON)).status).toBe(200);
    expect((await jobRow(IDS.J1)).status).toBe('closed');
    expect(await appRow(IDS.APP1)).toEqual({ status: 'rejected', closed_reason: 'job_removed' });
    expect(await outbox(IDS.E1, 'job_admin_update')).toEqual([{ params: expect.objectContaining({ action: 'closed', reasonCode: 'policy_violation', reason: 'Breaks the rules' }) }]);
    expect(await logs('close_job')).toMatchObject([{ admin_id: IDS.A1, target_id: IDS.J1, details: { from: 'open', to: 'closed', reason_code: 'policy_violation' } }]);
    const again = await as('admin').put(`/api/admin/jobs/${IDS.J1}/close`).send(REASON);
    expect(again.status).toBe(409);
    expect(await logs('close_job')).toHaveLength(1);
  });

  it('reopens a closed job and gives its applications back', async () => {
    await as('admin').put(`/api/admin/jobs/${IDS.J1}/close`).send(REASON);
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/reopen`).send({})).status).toBe(200);
    expect((await jobRow(IDS.J1)).status).toBe('open');
    expect(await appRow(IDS.APP1)).toEqual({ status: 'pending', closed_reason: null });
    expect(await logs('reopen_job')).toHaveLength(1);
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/reopen`).send({})).status).toBe(409);
  });

  it('marks a live job filled', async () => {
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/fill`).send({ note: 'Hired outside' })).status).toBe(200);
    expect((await jobRow(IDS.J1)).status).toBe('filled');
    expect(await appRow(IDS.APP1)).toEqual({ status: 'rejected', closed_reason: 'job_filled' });
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J3}/fill`).send({})).status).toBe(200);
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J4}/fill`).send({})).status).toBe(409);
  });

  it('restores a job an admin took down, and refuses one the employer cancelled', async () => {
    await as('admin').put(`/api/admin/jobs/${IDS.J1}/reject`).send({ reason_code: 'duplicate' });
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/restore`).send({})).status).toBe(200);
    expect(await jobRow(IDS.J1)).toMatchObject({ status: 'open', rejection_reason: null, rejected_at: null, approved_by: IDS.A1 });
    expect(await appRow(IDS.APP1)).toEqual({ status: 'pending', closed_reason: null });
    expect(await outbox(IDS.E1, 'job_admin_update')).toMatchObject([{ params: { action: 'restored' } }]);
    await db.updateTable('jobs').set({ status: 'cancelled' }).where('id', '=', IDS.J2).execute();
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J2}/restore`).send({})).status).toBe(409);
  });

  it('will not restore the job of a banned employer', async () => {
    await as('admin').put(`/api/admin/jobs/${IDS.J1}/reject`).send({ reason_code: 'duplicate' });
    await as('admin').put(`/api/admin/users/${IDS.E1}/ban`).send({});
    const res = await as('admin').put(`/api/admin/jobs/${IDS.J1}/restore`).send({});
    expect([res.status, res.body.code]).toEqual([409, 'EMPLOYER_NOT_IN_GOOD_STANDING']);
  });

  it('edits wording and pay with a reason, audits before and after, and ignores a no-op', async () => {
    const before = await jobRow(IDS.J1);
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/edit`).send({ title: 'Fixed title' })).status).toBe(400);
    const res = await as('admin').put(`/api/admin/jobs/${IDS.J1}/edit`).send({ title: 'Fixed title', salary_max: 40000, reason: 'Typo in title' });
    expect(res.status).toBe(200);
    expect(await jobRow(IDS.J1)).toMatchObject({ title: 'Fixed title', salary_max: 40000 });
    const [log] = await logs('edit_job');
    expect(log.details).toMatchObject({ reason: 'Typo in title', changes: { title: { from: before.title, to: 'Fixed title' }, salary_max: { from: before.salary_max, to: 40000 } } });
    expect(await outbox(IDS.E1, 'job_admin_update')).toMatchObject([{ params: { action: 'edited', reason: 'Typo in title' } }]);
    const noop = await as('admin').put(`/api/admin/jobs/${IDS.J1}/edit`).send({ title: 'Fixed title', reason: 'again' });
    expect(noop.body.data.changed).toBe(false);
    expect(await logs('edit_job')).toHaveLength(1);
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/edit`).send({ salary_min: 90000, reason: 'x' })).status).toBe(400);
    expect((await as('admin').put(`/api/admin/jobs/${IDS.J1}/edit`).send({ status: 'open', title: 'a', reason: 'x' })).status).toBe(400);
  });

  it('only moderators and super admins may act; support is refused everywhere', async () => {
    const support = await asAdminRole('support');
    const moderator = await asAdminRole('moderator');
    const calls: [string, string, object][] = [
      ['put', `/api/admin/jobs/${IDS.J1}/close`, REASON],
      ['put', `/api/admin/jobs/${IDS.J1}/fill`, {}],
      ['put', `/api/admin/jobs/${IDS.J1}/reopen`, {}],
      ['put', `/api/admin/jobs/${IDS.J1}/restore`, {}],
      ['put', `/api/admin/jobs/${IDS.J1}/edit`, { title: 'x', reason: 'y' }],
      ['put', `/api/admin/applications/${IDS.APP1}/close`, REASON],
      ['put', `/api/admin/applications/${IDS.APP1}/reopen`, {}],
      ['put', `/api/admin/interviews/${IDS.I1}/cancel`, REASON],
      ['delete', '/api/admin/invites/x', REASON],
      ['put', `/api/admin/jobs/${IDS.J1}/matches/exclude`, { ...REASON, worker_id: IDS.W2 }],
      ['delete', `/api/admin/jobs/${IDS.J1}/matches/${IDS.W2}`, {}],
    ];
    for (const [method, path, body] of calls) {
      const denied = await (support as unknown as Record<string, (p: string) => { send: (b: object) => Promise<{ status: number }> }>)[method](path).send(body);
      expect([denied.status, path]).toEqual([403, path]);
      const allowed = await (moderator as unknown as Record<string, (p: string) => { send: (b: object) => Promise<{ status: number }> }>)[method](path).send(body);
      expect([allowed.status === 403, path]).toEqual([false, path]);
    }
    expect(await db.selectFrom('admin_logs').select('id').where('admin_id', '=', support.id).execute()).toEqual([]);
  });
});

describe('application, interview, invite and match actions', () => {
  it('closes one application with a reason, cancels its interview and tells the worker; reopens it', async () => {
    await db.updateTable('scheduled_interviews').set({ application_id: IDS.APP1 }).where('id', '=', IDS.I1).execute();
    expect((await as('admin').put(`/api/admin/applications/${IDS.APP1}/close`).send({})).status).toBe(400);
    expect((await as('admin').put(`/api/admin/applications/${IDS.APP1}/close`).send(REASON)).status).toBe(200);
    expect(await appRow(IDS.APP1)).toEqual({ status: 'rejected', closed_reason: 'admin_removed' });
    expect((await db.selectFrom('scheduled_interviews').select('status').where('id', '=', IDS.I1).executeTakeFirstOrThrow()).status).toBe('cancelled');
    expect(await outbox(IDS.W1, 'application_closed')).toMatchObject([{ params: { reason: 'admin_removed' } }]);
    expect(await logs('close_application')).toMatchObject([{ target_type: 'job', target_id: IDS.J1, details: { application_id: IDS.APP1, reason_code: 'policy_violation' } }]);
    expect((await as('admin').put(`/api/admin/applications/${IDS.APP1}/close`).send(REASON)).status).toBe(409);

    expect((await as('admin').put(`/api/admin/applications/${IDS.APP1}/reopen`).send({})).status).toBe(200);
    expect(await appRow(IDS.APP1)).toEqual({ status: 'pending', closed_reason: null });
    expect(await outbox(IDS.W1, 'application_reopened')).toHaveLength(1);
  });

  it('refuses to reopen an application while its job is not live', async () => {
    await as('admin').put(`/api/admin/applications/${IDS.APP1}/close`).send(REASON);
    await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', IDS.J1).execute();
    expect((await as('admin').put(`/api/admin/applications/${IDS.APP1}/reopen`).send({})).status).toBe(409);
  });

  it('does not touch a hired application', async () => {
    await db.updateTable('applications').set({ status: 'hired' }).where('id', '=', IDS.APP1).execute();
    expect((await as('admin').put(`/api/admin/applications/${IDS.APP1}/close`).send(REASON)).status).toBe(409);
  });

  it('cancels an interview and tells both sides once', async () => {
    expect((await as('admin').put(`/api/admin/interviews/${IDS.I1}/cancel`).send(REASON)).status).toBe(200);
    expect((await db.selectFrom('scheduled_interviews').select('status').where('id', '=', IDS.I1).executeTakeFirstOrThrow()).status).toBe('cancelled');
    expect(await outbox(IDS.W1, 'interview_cancelled_by_admin')).toHaveLength(1);
    expect(await outbox(IDS.E1, 'interview_cancelled_by_admin')).toHaveLength(1);
    expect((await as('admin').put(`/api/admin/interviews/${IDS.I1}/cancel`).send(REASON)).status).toBe(409);
    expect(await logs('cancel_interview')).toHaveLength(1);
    expect((await as('admin').put('/api/admin/interviews/22222222-2222-4222-8222-222222222222/cancel').send(REASON)).status).toBe(404);
  });

  it('revokes an invite so the worker no longer sees it', async () => {
    const invite = await db.insertInto('job_invites').values({ job_id: IDS.J3, worker_id: IDS.W1, employer_id: IDS.E2, score: 80 }).returning('id').executeTakeFirstOrThrow();
    const seen = () => as('worker').get('/api/workers/invites');
    expect((await seen()).body.data.map((j: { id: string }) => j.id)).toContain(IDS.J3);
    expect((await as('admin').delete(`/api/admin/invites/${invite.id}`).send(REASON)).status).toBe(200);
    expect((await seen()).body.data.map((j: { id: string }) => j.id)).not.toContain(IDS.J3);
    expect(await logs('revoke_invite')).toMatchObject([{ target_id: IDS.J3, details: { worker_id: IDS.W1 } }]);
    expect((await as('admin').delete(`/api/admin/invites/${invite.id}`).send(REASON)).status).toBe(404);
  });

  it('hides a worker from a job’s suggestions and brings them back', async () => {
    await db.deleteFrom('applications').execute();
    await db.updateTable('worker_profiles').set({ skills: [], preferred_job_types: [] }).execute();
    await addJob('mt-job');
    await addWorker('mt-1');
    const hidden = async () => (await as('admin').get('/api/admin/jobs/mt-job/360')).body.data.matches as { suggested: { worker_id: string }[]; hidden: { worker_id: string }[] };
    const employerSees = async () => (await as('employer').get('/api/employers/jobs/mt-job/suggested-workers')).body.data as { user_id: string }[];
    expect((await employerSees()).map(w => w.user_id)).toEqual(['mt-1']);
    expect((await as('admin').put('/api/admin/jobs/mt-job/matches/exclude').send({ ...REASON, worker_id: 'mt-1' })).status).toBe(200);
    expect(await employerSees()).toEqual([]);
    expect((await hidden()).hidden.map(h => h.worker_id)).toEqual(['mt-1']);
    expect((await hidden()).suggested).toEqual([]);
    await as('admin').put('/api/admin/jobs/mt-job/matches/exclude').send({ ...REASON, worker_id: 'mt-1' });
    expect(await logs('exclude_match')).toHaveLength(1);
    expect((await as('admin').delete('/api/admin/jobs/mt-job/matches/mt-1')).status).toBe(200);
    expect((await employerSees()).map(w => w.user_id)).toEqual(['mt-1']);
    expect((await hidden()).suggested.map(h => h.worker_id)).toEqual(['mt-1']);
    expect(await logs('include_match')).toHaveLength(1);
    expect((await as('admin').put('/api/admin/jobs/mt-job/matches/exclude').send({ ...REASON, worker_id: 'nobody' })).status).toBe(404);
  });
});

describe('Jobs to check (post-moderation)', () => {
  const post = (description: string) =>
    as('employer').post('/api/employers/jobs').send({ title: 'Packing helper', description, job_type: 'helper', employment_type: 'full-time', city: 'Pune' });

  it('lists a live flagged job risky-first, and marking it checked clears it without telling anyone', async () => {
    // The seeded draft and closed jobs would use up the free job limit.
    await db.deleteFrom('jobs').where('id', 'in', [IDS.J2, IDS.J4]).execute();
    const clean = (await post('Pack parcels, 8 hours')).body.data;
    const risky = (await post('Send money first on UPI')).body.data;
    expect([clean.status, risky.status]).toEqual(['open', 'open']);
    const queue = (await as('admin').get('/api/admin/queues/flagged_jobs')).body.data as { id: string; status: string }[];
    const ids = queue.map(j => j.id);
    expect(ids.indexOf(risky.id)).toBeLessThan(ids.indexOf(clean.id));
    expect(queue.find(j => j.id === risky.id)).toMatchObject({ status: 'open' });
    const summary = (await as('admin').get('/api/admin/queues')).body.data;
    expect(summary.flagged_jobs.total).toBe(queue.length);

    const decided = await as('admin').post('/api/admin/queues/flagged_jobs/decisions').send({ decision: 'approve', ids: [risky.id] });
    expect(decided.body.data.decided).toEqual([risky.id]);
    expect(await jobRow(risky.id)).toMatchObject({ status: 'open', moderation_reasons: [], approved_by: IDS.A1 });
    expect(await outbox(IDS.E1, 'job_approved')).toEqual([]);
    expect(await logs('approve_job')).toMatchObject([{ details: { from: 'open', to: 'open', checked: true, held_for: ['risky_phrase', 'new_employer'] } }]);
    expect((await as('admin').get('/api/admin/queues/flagged_jobs')).body.data.map((j: { id: string }) => j.id)).not.toContain(risky.id);
  });

  it('takes a live flagged job down in one step from the queue', async () => {
    const risky = (await post('Send money first on UPI')).body.data;
    await as('admin').post('/api/admin/queues/flagged_jobs/decisions').send({ decision: 'reject', ids: [risky.id], reason_code: 'asks_for_money' });
    expect(await jobRow(risky.id)).toMatchObject({ status: 'cancelled', rejection_reason: 'asks_for_money' });
  });
});
