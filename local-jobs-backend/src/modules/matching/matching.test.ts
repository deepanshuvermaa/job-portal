import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../../app';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS, signAccess } from '../../../test/helpers/fixtures';
import { addJob, addWorker } from '../../../test/helpers/matching';
import { INVITES_PER_DAY } from './repository';

useSeededDatabase();

const J = 'mt-job';
const suggested = (jobId = J, query = '') => as('employer').get(`/api/employers/jobs/${jobId}/suggested-workers${query}`);
const invite = (workerId: string, jobId = J, persona: 'employer' | 'otherEmployer' = 'employer') =>
  as(persona).post(`/api/employers/jobs/${jobId}/invites`).send({ worker_id: workerId });
const inviteMessages = (userId: string) =>
  db.selectFrom('notification_outbox').select(['params', 'dedupe_key']).where('user_id', '=', userId).where('template', '=', 'job_invite').execute();

/** The seeded workers and jobs would crowd the lists, so each test starts from its own rows. */
beforeEach(async () => {
  await db.deleteFrom('applications').execute();
  await db.updateTable('worker_profiles').set({ skills: [], preferred_job_types: [] }).execute();
  await addJob(J, { required_skills: ['driving', 'licence'] });
  await addWorker('mt-1', { skills: ['driving', 'licence'], bio: 'Ten years on the road', contact_phone: '9111111111' });
  await addWorker('mt-2', { skills: ['driving'], preferred_job_types: ['cook'] });
});

describe('GET /api/employers/jobs/:jobId/suggested-workers', () => {
  it('lists workers best first with tier, score, reasons and public profile fields, and never a phone number', async () => {
    const res = await suggested();
    expect(res.status).toBe(200);
    expect(res.body.data.map((w: { user_id: string }) => w.user_id)).toEqual(['mt-1', 'mt-2']);
    const [best] = res.body.data;
    expect(best).toMatchObject({
      user_id: 'mt-1', full_name: 'Worker mt-1', city: 'Pune', tier: 'good', score: 100, invited_at: null, unlocked: false,
      reasons: { skills: { matched: 2, near: 0, of: 2 }, job_type: 'same', pay: 'fits', experience: 'meets' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/9111111111|contact_phone|aadhaar|address|phone/i);
    expect(res.body.pagination).toMatchObject({ page: 1, total: 2 });
  });

  it('pages the same ranking', async () => {
    const second = await suggested(J, '?limit=1&page=2');
    expect(second.body.data.map((w: { user_id: string }) => w.user_id)).toEqual(['mt-2']);
    expect(second.body.pagination).toMatchObject({ page: 2, limit: 1, total: 2, totalPages: 2 });
  });

  it('marks invited workers and workers this employer already unlocked', async () => {
    await invite('mt-1');
    await db.insertInto('contact_unlocks').values({ employer_id: IDS.E1, worker_id: 'mt-2' }).execute();
    const rows = Object.fromEntries((await suggested()).body.data.map((w: { user_id: string }) => [w.user_id, w]));
    expect(rows['mt-1'].invited_at).toEqual(expect.any(String));
    expect(rows['mt-1'].unlocked).toBe(false);
    expect(rows['mt-2']).toMatchObject({ invited_at: null, unlocked: true });
  });

  it('does not show another employer’s unlock or invite, and drops a worker who applies', async () => {
    await db.insertInto('contact_unlocks').values({ employer_id: IDS.E2, worker_id: 'mt-1' }).execute();
    expect((await suggested()).body.data[0].unlocked).toBe(false);
    await db.insertInto('applications').values({ job_id: J, worker_id: 'mt-1', status: 'pending' }).execute();
    expect((await suggested()).body.data.map((w: { user_id: string }) => w.user_id)).toEqual(['mt-2']);
  });

  it('answers 404 for an unknown job, 403 for someone else’s job and 409 for a job that is not open', async () => {
    expect((await suggested('no-such-job')).status).toBe(404);
    expect((await as('otherEmployer').get(`/api/employers/jobs/${J}/suggested-workers`)).status).toBe(403);
    await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', J).execute();
    const closed = await suggested();
    expect([closed.status, closed.body.code]).toEqual([409, 'JOB_NOT_OPEN']);
  });

  it('is for employers only', async () => {
    expect((await as('worker').get(`/api/employers/jobs/${J}/suggested-workers`)).status).toBe(403);
    expect((await as('admin').get(`/api/employers/jobs/${J}/suggested-workers`)).status).toBe(403);
  });
});

describe('POST /api/employers/jobs/:jobId/invites', () => {
  it('records the invite and queues the job_invite message with the employer, job and city', async () => {
    const res = await invite('mt-1');
    expect([res.status, res.body.data]).toEqual([200, { invited: true, already: false }]);
    expect(await inviteMessages('mt-1')).toEqual([{ params: { jobId: J, jobTitle: `Job ${J}`, employerName: 'Acme Logistics', city: 'Pune' }, dedupe_key: J }]);
    const stored = await db.selectFrom('job_invites').select(['employer_id', 'score']).where('worker_id', '=', 'mt-1').executeTakeFirstOrThrow();
    expect(stored).toEqual({ employer_id: IDS.E1, score: 100 });
  });

  it('is a 200 no-op the second time: no second row and no second message', async () => {
    await invite('mt-1');
    const again = await invite('mt-1');
    expect([again.status, again.body.data]).toEqual([200, { invited: true, already: true }]);
    expect(await db.selectFrom('job_invites').selectAll().execute()).toHaveLength(1);
    expect(await inviteMessages('mt-1')).toHaveLength(1);
  });

  it('allows 20 new invites an IST day and refuses the 21st with 429, but still accepts a repeat', async () => {
    await db.deleteFrom('jobs').where('id', '=', J).execute();
    await addJob(J);
    for (let i = 0; i < INVITES_PER_DAY; i += 1) await addWorker(`mt-bulk-${i}`);
    for (let i = 0; i < INVITES_PER_DAY; i += 1) expect((await invite(`mt-bulk-${i}`)).status).toBe(200);
    const over = await invite('mt-1');
    expect([over.status, over.body.code]).toEqual([429, 'RATE_LIMITED']);
    expect((await invite('mt-bulk-0')).status).toBe(200);
    expect(await inviteMessages('mt-1')).toEqual([]);
  });

  it('counts the day from IST midnight, so yesterday’s invites do not count', async () => {
    for (let i = 0; i < INVITES_PER_DAY; i += 1) {
      await addWorker(`mt-old-${i}`);
      await db.insertInto('job_invites').values({ job_id: J, worker_id: `mt-old-${i}`, employer_id: IDS.E1, score: 90, created_at: new Date(Date.now() - 36 * 3_600_000) }).execute();
    }
    expect((await invite('mt-1')).status).toBe(200);
  });

  it('counts per employer', async () => {
    for (let i = 0; i < INVITES_PER_DAY; i += 1) {
      await addWorker(`mt-e1-${i}`);
      await db.insertInto('job_invites').values({ job_id: J, worker_id: `mt-e1-${i}`, employer_id: IDS.E1, score: 90 }).execute();
    }
    await addJob('mt-job-e2', { employer_id: IDS.E2 });
    expect((await invite('mt-1', 'mt-job-e2', 'otherEmployer')).status).toBe(200);
  });

  it('refuses someone else’s job (403), an unknown job (404) and a job that is not open (409)', async () => {
    expect((await invite('mt-1', J, 'otherEmployer')).status).toBe(403);
    expect((await invite('mt-1', 'no-such-job')).status).toBe(404);
    await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', J).execute();
    expect((await invite('mt-1')).body.code).toBe('JOB_NOT_OPEN');
  });

  it('refuses a worker who already applied, with a message for the employer', async () => {
    await db.insertInto('applications').values({ job_id: J, worker_id: 'mt-1', status: 'pending' }).execute();
    const res = await invite('mt-1');
    expect([res.status, res.body.code]).toEqual([409, 'ALREADY_APPLIED']);
    expect(res.body.error).toBe('This worker has already applied to this job');
  });

  it('refuses a worker an admin hid from this job (409 WORKER_EXCLUDED), but not for another job, and an earlier invite stays a no-op', async () => {
    await addJob('mt-job-2');
    expect((await invite('mt-2')).status).toBe(200);
    await db.insertInto('job_match_exclusions').values([
      { job_id: J, worker_id: 'mt-1', reason_code: 'policy_violation' },
      { job_id: J, worker_id: 'mt-2', reason_code: 'policy_violation' },
    ]).execute();
    const res = await invite('mt-1');
    expect([res.status, res.body.code]).toEqual([409, 'WORKER_EXCLUDED']);
    expect(res.body.error).toBe("This worker can't be invited to this job.");
    expect(await db.selectFrom('job_invites').select('id').where('worker_id', '=', 'mt-1').execute()).toEqual([]);
    expect(await inviteMessages('mt-1')).toEqual([]);
    expect((await invite('mt-1', 'mt-job-2')).status).toBe(200);
    const again = await invite('mt-2');
    expect([again.status, again.body.data]).toEqual([200, { invited: true, already: true }]);
  });

  it('refuses a banned, deleted or unknown worker and an employer account', async () => {
    await addWorker('mt-banned', {}, { is_active: false });
    expect((await invite('mt-banned')).status).toBe(404);
    expect((await invite('nobody')).status).toBe(404);
    expect((await invite(IDS.E2)).status).toBe(404);
  });

  it('validates the body and is for employers only', async () => {
    expect((await as('employer').post(`/api/employers/jobs/${J}/invites`).send({})).status).toBe(400);
    expect((await as('worker').post(`/api/employers/jobs/${J}/invites`).send({ worker_id: 'mt-1' })).status).toBe(403);
  });
});

describe('what the worker sees', () => {
  const asWorker = (id: string) => ({ get: (path: string) => request(app).get(path).set('Authorization', `Bearer ${signAccess(id, 'worker')}`) });

  beforeEach(async () => {
    await addJob('mt-job-2');
    await addJob('mt-job-3');
    await db.insertInto('job_invites').values([
      { job_id: J, worker_id: 'mt-1', employer_id: IDS.E1, score: 90, created_at: new Date(Date.now() - 3_000) },
      { job_id: 'mt-job-2', worker_id: 'mt-1', employer_id: IDS.E1, score: 90, created_at: new Date(Date.now() - 2_000) },
      { job_id: 'mt-job-3', worker_id: 'mt-1', employer_id: IDS.E1, score: 90, created_at: new Date(Date.now() - 1_000) },
    ]).execute();
  });

  it('lists invites newest first with the employer, leaving out closed jobs and jobs already applied to', async () => {
    await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', 'mt-job-2').execute();
    expect((await asWorker('mt-1').get('/api/workers/invites')).body.data.map((j: { id: string }) => j.id)).toEqual(['mt-job-3', J]);
    await db.insertInto('applications').values({ job_id: 'mt-job-3', worker_id: 'mt-1', status: 'pending' }).execute();
    const res = await asWorker('mt-1').get('/api/workers/invites');
    expect(res.body.data.map((j: { id: string }) => j.id)).toEqual([J]);
    // QW-01: the same `employer` object as the feed and job detail, so the invite strip can name the employer.
    expect(res.body.data[0]).toMatchObject({ employer: { business_name: 'Acme Logistics' }, invited_at: expect.any(String) });
    expect(res.body.data[0]).not.toHaveProperty('employer_business_name');
  });

  it('shows another worker none of them', async () => {
    expect((await asWorker('mt-2').get('/api/workers/invites')).body.data).toEqual([]);
  });

  it('marks the invited job in the feed, with tier and reasons, and leaves the others unmarked', async () => {
    const res = await asWorker('mt-1').get('/api/workers/jobs/recommended');
    const byId = Object.fromEntries(res.body.data.map((j: { id: string }) => [j.id, j]));
    expect(byId[J]).toMatchObject({ match_tier: 'good', match_score: expect.any(Number), match_reasons: { skills: { of: 2 } }, invited_at: expect.any(String) });
    const other = (await asWorker('mt-2').get('/api/workers/jobs/recommended')).body.data[0];
    expect(other.invited_at).toBeNull();
  });

  it('carries invited_at on the job detail for the invited worker, and not for anyone else', async () => {
    expect((await asWorker('mt-1').get(`/api/jobs/${J}`)).body.data.invited_at).toEqual(expect.any(String));
    expect((await asWorker('mt-2').get(`/api/jobs/${J}`)).body.data.invited_at).toBeNull();
    expect((await as('employer').get(`/api/jobs/${J}`)).body.data).not.toHaveProperty('invited_at');
  });
});
