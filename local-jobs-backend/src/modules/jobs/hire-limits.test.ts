import { describe, expect, it, vi } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { insertJob } from '../../../test/helpers/hire-loop';
import * as moderation from './moderation';

useSeededDatabase();

const newJob = { title: 'Cook', description: 'Cook meals', job_type: 'cook', employment_type: 'full-time', city: 'Pune' };
const create = (persona: 'employer' | 'otherEmployer' = 'employer') => as(persona).post('/api/employers/jobs').send(newJob);
const statusOf = async (id: string) => (await db.selectFrom('jobs').select('status').where('id', '=', id).executeTakeFirstOrThrow()).status;

describe('active job limit (PLAN_LIMIT)', () => {
  it('verified employers get 3 active jobs (open or awaiting approval) without a plan', async () => {
    expect((await create()).status).toBe(201);
    const fourth = await create();
    expect([fourth.status, fourth.body.code]).toEqual([403, 'PLAN_LIMIT']);
    expect(fourth.body.error).toMatch(/upgrade/i);
  });

  it('unverified employers get 1', async () => {
    await db.updateTable('employer_profiles').set({ verification_status: 'pending' }).where('user_id', '=', IDS.E1).execute();
    await db.deleteFrom('jobs').where('id', '=', IDS.J2).execute();
    expect((await create()).status).toBe(403);
    await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', IDS.J1).execute();
    expect((await create()).status).toBe(201);
    expect((await create()).body.code).toBe('PLAN_LIMIT');
  });

  it('an active plan raises the limit; an expired one does not', async () => {
    await db.insertInto('subscriptions').values({ employer_id: IDS.E1, plan: 'starter', credits_per_month: 15, max_active_jobs: 5, price: 499, status: 'active', expires_at: new Date(Date.now() - 86_400_000) }).execute();
    await create();
    expect((await create()).body.code).toBe('PLAN_LIMIT');
    await db.updateTable('subscriptions').set({ expires_at: new Date(Date.now() + 86_400_000) }).where('employer_id', '=', IDS.E1).execute();
    expect((await create()).status).toBe(201);
    expect((await create()).status).toBe(201);
    expect((await create()).body.code).toBe('PLAN_LIMIT');
  });

  it('closed, filled and cancelled jobs do not count; reopening a job needs a free slot', async () => {
    await insertJob('extra', 'Pune', { status: 'draft' });
    const reopen = await as('employer').put(`/api/employers/jobs/${IDS.J4}/reopen`);
    expect([reopen.status, reopen.body.code]).toEqual([403, 'PLAN_LIMIT']);
    await as('employer').put(`/api/employers/jobs/${IDS.J1}/close`);
    expect((await as('employer').put(`/api/employers/jobs/${IDS.J4}/reopen`)).status).toBe(200);
  });

  it('cannot be dodged through a template', async () => {
    await create();
    const res = await as('employer').post(`/api/employers/templates/${IDS.T1}/create-job`);
    expect([res.status, res.body.code]).toEqual([403, 'PLAN_LIMIT']);
  });

  it('two posts racing for the last slot leave one job', async () => {
    const results = await Promise.all([create(), create()]);
    expect(results.map(r => r.status).sort()).toEqual([201, 403]);
  });

  it('counts per employer', async () => {
    await create();
    expect((await create()).status).toBe(403);
    expect((await create('otherEmployer')).status).toBe(201);
  });
});

describe('moderateJob seam', () => {
  it('publishes ordinary content and holds scam phrases, with the phrase as the reason', () => {
    const employer = { userId: IDS.E1, verification_status: 'approved', auto_approve_jobs: true };
    expect(moderation.moderateJob({ title: 'Cook', description: 'Lunch shift, food included' }, employer)).toEqual({ decision: 'publish' });
    expect(moderation.moderateJob({ title: 'Data entry', description: 'Pay a registration fee of 500 to join' }, employer)).toEqual({
      decision: 'hold',
      reasons: ['registration fee'],
    });
  });

  it('flags a scam ad from an auto-approved employer but still publishes it (no stub)', async () => {
    await db.updateTable('employer_profiles').set({ auto_approve_jobs: true }).where('user_id', '=', IDS.E1).execute();
    await db.deleteFrom('jobs').where('id', '=', IDS.J2).execute();
    const res = await as('employer').post('/api/employers/jobs').send({ ...newJob, description: 'रजिस्ट्रेशन फीस 300 रुपये जमा करें, फिर जॉइनिंग' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('open');
    expect(res.body.data.moderation_reasons).toContain('risky_phrase');
  });

  it('a hold on create flags the job and publishes it, even for an auto-approved employer', async () => {
    await db.updateTable('employer_profiles').set({ auto_approve_jobs: true }).where('user_id', '=', IDS.E1).execute();
    await db.deleteFrom('jobs').where('id', '=', IDS.J2).execute();
    const spy = vi.spyOn(moderation, 'moderateJob').mockReturnValue({ decision: 'hold', reasons: ['registration fee'] });
    const res = await create();
    expect(res.body.data).toMatchObject({ status: 'open', moderation_reasons: ['risky_phrase'] });
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ title: 'Cook' }), expect.objectContaining({ userId: IDS.E1, auto_approve_jobs: true }));
    spy.mockReturnValue({ decision: 'publish' });
    expect((await create()).body.data.status).toBe('open');
    spy.mockRestore();
  });

  it('a content edit to an open job is judged again and a hold flags it while it stays live', async () => {
    const spy = vi.spyOn(moderation, 'moderateJob').mockReturnValue({ decision: 'hold', reasons: ['deposit'] });
    for (const change of [{ title: 'New title' }, { description: 'Pay a deposit' }, { salary_max: 99999 }, { contact_phone: '9876543210' }, { required_skills: ['x'] }]) {
      await db.updateTable('jobs').set({ status: 'open', approved_at: new Date(), moderation_reasons: [], moderation_phrases: [] }).where('id', '=', IDS.J1).execute();
      await as('employer').put(`/api/employers/jobs/${IDS.J1}`).send(change);
      expect(await statusOf(IDS.J1), JSON.stringify(change)).toBe('open');
      const flags = await db.selectFrom('jobs').select('moderation_reasons').where('id', '=', IDS.J1).executeTakeFirstOrThrow();
      expect(flags.moderation_reasons, JSON.stringify(change)).toContain('risky_phrase');
    }
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'New title', required_skills: ['x'] }), expect.anything());
    spy.mockRestore();
  });

  it('the merged job, not only the edit, goes to moderation', async () => {
    const spy = vi.spyOn(moderation, 'moderateJob');
    await as('employer').put(`/api/employers/jobs/${IDS.J1}`).send({ salary_max: 22000 });
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delivery Driver', salary_max: 22000 }), expect.anything());
    spy.mockRestore();
  });

  it('edits that change no moderated field skip moderation', async () => {
    const spy = vi.spyOn(moderation, 'moderateJob');
    await as('employer').put(`/api/employers/jobs/${IDS.J1}`).send({ working_hours: '9 to 6' });
    await as('employer').put(`/api/employers/jobs/${IDS.J2}`).send({ working_hours: '10 to 7' });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('a wording edit of a job not yet live is judged again but stays a draft', async () => {
    const spy = vi.spyOn(moderation, 'moderateJob');
    await as('employer').put(`/api/employers/jobs/${IDS.J2}`).send({ title: 'Draft edit' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await statusOf(IDS.J2)).toBe('draft');
    spy.mockRestore();
  });

  it('a publish decision leaves an edited live job open', async () => {
    await as('employer').put(`/api/employers/jobs/${IDS.J1}`).send({ title: 'Senior Driver' });
    expect(await statusOf(IDS.J1)).toBe('open');
  });
});
