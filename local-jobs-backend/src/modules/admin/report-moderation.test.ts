import { describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const update = (body: object, id: string = IDS.R1) => as('admin').put(`/api/admin/reports/${id}`).send(body);
const reportRow = () => db.selectFrom('reports').select(['status', 'resolved_by', 'admin_notes']).where('id', '=', IDS.R1).executeTakeFirstOrThrow();
const toldReporter = () => db.selectFrom('notification_outbox').select('params').where('user_id', '=', IDS.W1).where('template', '=', 'report_resolved').execute();

describe('the report card (A-12)', () => {
  it('names the reporter and the job, and links both by id', async () => {
    const res = await as('admin').get('/api/admin/reports');
    expect(res.body.data[0]).toMatchObject({
      id: IDS.R1,
      reporter: { id: IDS.W1, name: 'Ravi Kumar', role: 'worker' },
      reported_job: { id: IDS.J3, title: 'Cook', status: 'open' },
      reported_user: null,
    });
  });

  it('names the reported person', async () => {
    await db.insertInto('reports').values({ reporter_id: IDS.W1, reported_user_id: IDS.E1, reason: 'fraud', description: 'Asked me for money' }).execute();
    const res = await as('admin').get('/api/admin/reports');
    expect(res.body.data.find((r: { reported_user: unknown }) => r.reported_user)).toMatchObject({ reported_user: { id: IDS.E1, name: 'Acme Logistics', role: 'employer' } });
  });
});

describe('resolving a report can act on it (A-02)', () => {
  it('takes the reported job down in the same step and tells the reporter we acted', async () => {
    const res = await update({ status: 'resolved', action: 'take_down_job', admin_notes: 'Scam' });
    expect(res.status).toBe(200);
    expect(await db.selectFrom('jobs').select(['status', 'rejection_reason']).where('id', '=', IDS.J3).executeTakeFirstOrThrow()).toEqual({ status: 'cancelled', rejection_reason: 'policy_violation' });
    expect(await reportRow()).toEqual({ status: 'resolved', resolved_by: IDS.A1, admin_notes: 'Scam' });
    expect(await toldReporter()).toEqual([{ params: { reportId: IDS.R1, outcome: 'acted' } }]);
    const app = await db.selectFrom('applications').select('closed_reason').where('id', '=', IDS.APP2).executeTakeFirstOrThrow();
    expect(app.closed_reason).toBe('job_removed');
    const log = await db.selectFrom('admin_logs').select('details').where('action', '=', 'reject_job').executeTakeFirstOrThrow();
    expect(log.details).toMatchObject({ report_id: IDS.R1, reason_code: 'policy_violation' });
  });

  it('uses the preset the moderator picked', async () => {
    await update({ status: 'resolved', action: 'take_down_job', reason_code: 'looks_like_scam' });
    const job = await db.selectFrom('jobs').select('rejection_reason').where('id', '=', IDS.J3).executeTakeFirstOrThrow();
    expect(job.rejection_reason).toBe('looks_like_scam');
  });

  it('leaves the job alone without an action, and tells the reporter we looked into it', async () => {
    expect((await update({ status: 'resolved' })).status).toBe(200);
    expect((await db.selectFrom('jobs').select('status').where('id', '=', IDS.J3).executeTakeFirstOrThrow()).status).toBe('open');
    expect(await toldReporter()).toEqual([{ params: { reportId: IDS.R1, outcome: 'reviewed' } }]);
  });

  it('does not tell the reporter while the report is still being checked', async () => {
    await update({ status: 'investigating' });
    expect(await toldReporter()).toEqual([]);
    expect((await reportRow()).resolved_by).toBeNull();
  });

  it('refuses a take-down on a dismissal, on a user report and on a job that is no longer live, leaving the report open', async () => {
    expect((await update({ status: 'dismissed', action: 'take_down_job' })).status).toBe(400);
    await db.updateTable('jobs').set({ status: 'closed' }).where('id', '=', IDS.J3).execute();
    expect((await update({ status: 'resolved', action: 'take_down_job' })).status).toBe(409);
    expect((await reportRow()).status).toBe('pending');
    await db.insertInto('reports').values({ id: 'report-user', reporter_id: IDS.W1, reported_user_id: IDS.E1, reason: 'fraud', description: 'Asked me for money' }).execute();
    expect((await update({ status: 'resolved', action: 'take_down_job' }, 'report-user')).status).toBe(400);
  });

  it('lets support close a report but not take a job down', async () => {
    const support = await asAdminRole('support');
    expect((await support.put(`/api/admin/reports/${IDS.R1}`).send({ status: 'resolved', action: 'take_down_job' })).status).toBe(403);
    expect((await support.put(`/api/admin/reports/${IDS.R1}`).send({ status: 'resolved' })).status).toBe(200);
  });

  it('tells the reporter when the queue closes a report in bulk', async () => {
    await as('admin').post('/api/admin/queues/reports/decisions').send({ decision: 'reject', ids: [IDS.R1], reason: 'Not a scam' });
    expect(await toldReporter()).toEqual([{ params: { reportId: IDS.R1, outcome: 'reviewed' } }]);
  });
});

describe('closed reports are final (A-12)', () => {
  it.each(['resolved', 'dismissed'])('refuses any change to a %s report', async status => {
    expect((await update({ status })).status).toBe(200);
    for (const next of ['pending', 'investigating', 'resolved']) {
      const res = await update({ status: next });
      expect([res.status, res.body.code]).toEqual([409, 'CONFLICT']);
    }
    expect((await reportRow()).status).toBe(status);
  });
});
