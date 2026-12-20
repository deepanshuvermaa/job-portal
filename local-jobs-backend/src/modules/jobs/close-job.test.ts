import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { render } from '../../platform/notify/templates';

useSeededDatabase();

const INTERVIEW = '22222222-2222-4222-8222-222222222222';

const application = (id: string) =>
  db.selectFrom('applications').select(['status', 'closed_reason']).where('id', '=', id).executeTakeFirstOrThrow();

describe('QW-03: an employer closing an open job closes its waiting applications', () => {
  it('closes them with job_closed, cancels their open interviews and tells each worker, in one go', async () => {
    expect(await application(IDS.APP1)).toEqual({ status: 'shortlisted', closed_reason: null });
    await db
      .insertInto('scheduled_interviews')
      .values({ id: INTERVIEW, application_id: IDS.APP1, worker_id: IDS.W1, employer_id: IDS.E1, job_id: IDS.J1, interview_type: 'call', scheduled_at: new Date(Date.now() + 86_400_000), duration_minutes: 30, status: 'scheduled' })
      .execute();
    expect((await as('employer').put(`/api/employers/jobs/${IDS.J1}/close`)).status).toBe(200);

    expect(await application(IDS.APP1)).toEqual({ status: 'rejected', closed_reason: 'job_closed' });
    const interview = await db.selectFrom('scheduled_interviews').select('status').where('id', '=', INTERVIEW).executeTakeFirstOrThrow();
    expect(interview.status).toBe('cancelled');
    const outbox = await db.selectFrom('notification_outbox').select(['template', 'params']).where('user_id', '=', IDS.W1).where('template', '=', 'application_closed').execute();
    expect(outbox).toEqual([{ template: 'application_closed', params: expect.objectContaining({ applicationId: IDS.APP1, reason: 'job_closed' }) }]);
    // A hired application on another job is untouched.
    expect(await application(IDS.APP3)).toEqual({ status: 'hired', closed_reason: null });
  });

  it('gives the applications back when the employer reopens the job', async () => {
    await as('employer').put(`/api/employers/jobs/${IDS.J1}/close`);
    expect((await as('employer').put(`/api/employers/jobs/${IDS.J1}/reopen`)).status).toBe(200);
    expect(await application(IDS.APP1)).toEqual({ status: 'pending', closed_reason: null });
  });

  it('leaves applications alone when a draft is cancelled', async () => {
    await db.insertInto('applications').values({ id: 'app-w2-j2', job_id: IDS.J2, worker_id: IDS.W2, status: 'pending' }).execute();
    expect((await as('employer').put(`/api/employers/jobs/${IDS.J2}/close`)).status).toBe(200);
    expect(await application('app-w2-j2')).toEqual({ status: 'pending', closed_reason: null });
  });

  it('tells the worker in their language that the employer closed the job', () => {
    const params = { applicationId: 'a1', jobTitle: 'Driver', reason: 'job_closed' };
    expect(render('application_closed', params, 'en', 'worker').body).toContain('The employer closed Driver');
    expect(render('application_closed', params, 'hi', 'worker').body).toContain('मालिक ने Driver की नौकरी बंद कर दी है');
  });
});
