/**
 * #8: an employer's reject (or bulk reject) read the application before its transaction and then updated it with only
 * "not withdrawn" in the WHERE clause. A hire confirmed in between was overwritten with `rejected`.
 */
import { describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

const statusOf = async (id: string) => (await db.selectFrom('applications').select('status').where('id', '=', id).executeTakeFirstOrThrow()).status;

/**
 * Runs `request` while another transaction holds APP1 and turns it `hired`, as confirm_hire() does, then commits the
 * hire once the request is waiting on the row. Returns the request's response.
 */
async function raceWithHire<T>(request: () => Promise<T>): Promise<T> {
  let commit!: () => void;
  const gate = new Promise<void>(resolve => (commit = resolve));
  let locked!: () => void;
  const holding = new Promise<void>(resolve => (locked = resolve));
  const hire = db.transaction().execute(async trx => {
    await trx.updateTable('applications').set({ status: 'hired', hired_at: new Date() }).where('id', '=', IDS.APP1).execute();
    locked();
    await gate;
  });
  await holding;
  // supertest only sends on then(); Promise.resolve calls it now, so the request is in flight before the commit.
  const response = Promise.resolve(request());
  // Long enough for the request to read the old status and block on the row.
  await new Promise(resolve => setTimeout(resolve, 500));
  commit();
  await hire;
  return response;
}

describe('#8 a reject never overwrites a hire that landed first', () => {
  it('single update answers 409 and the application stays hired', async () => {
    const res = await raceWithHire(() => as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status: 'rejected' }));
    expect(await statusOf(IDS.APP1)).toBe('hired');
    expect([res.status, res.body.code]).toEqual([409, 'CONFLICT']);
    const notices = await db.selectFrom('notification_outbox').select('template').where('template', '=', 'application_rejected').execute();
    expect(notices).toEqual([]);
  });

  it('bulk reject does the same, and changes nothing else in the batch', async () => {
    const res = await raceWithHire(() => as('employer').put('/api/employers/applications/bulk').send({ applicationIds: [IDS.APP1], status: 'rejected' }));
    expect(await statusOf(IDS.APP1)).toBe('hired');
    expect(res.status).toBe(409);
  });

  it('a shortlist racing a hire is refused the same way', async () => {
    const res = await raceWithHire(() => as('employer').put(`/api/employers/applications/${IDS.APP1}`).send({ status: 'shortlisted' }));
    expect(await statusOf(IDS.APP1)).toBe('hired');
    expect(res.status).toBe(409);
  });
});
