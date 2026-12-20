import { describe, expect, it } from 'vitest';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { inTransaction } from '../db/db';
import { enqueueNotification } from './enqueue';

useSeededDatabase();

const outboxFor = (userId: string) =>
  db.selectFrom('notification_outbox').select(['template', 'params', 'status', 'dedupe_key']).where('user_id', '=', userId).execute();

describe('enqueueNotification (transactional outbox)', () => {
  it('commits with the change that caused it', async () => {
    await inTransaction(trx =>
      enqueueNotification(trx, { userId: IDS.W1, template: 'hired', params: { applicationId: 'a-1', jobTitle: 'Driver' } }),
    );
    expect(await outboxFor(IDS.W1)).toEqual([
      { template: 'hired', params: { applicationId: 'a-1', jobTitle: 'Driver' }, status: 'pending', dedupe_key: null },
    ]);
  });

  it('is rolled back when the change is rolled back', async () => {
    await expect(
      inTransaction(async trx => {
        await enqueueNotification(trx, { userId: IDS.W1, template: 'account_verified', params: {} });
        throw new Error('the change failed');
      }),
    ).rejects.toThrow('the change failed');
    expect(await outboxFor(IDS.W1)).toEqual([]);
  });

  it('enqueues once per dedupe key, and always when there is none', async () => {
    const reminder = { interviewId: 'i-1', jobTitle: 'Cook', scheduledAt: '2026-12-21T10:00:00.000Z' };
    for (let i = 0; i < 2; i += 1) {
      await enqueueNotification(db, { userId: IDS.W1, template: 'interview_reminder_2h', params: reminder, dedupeKey: 'i-1' });
      await enqueueNotification(db, { userId: IDS.W1, template: 'account_verified', params: {} });
    }
    const rows = await outboxFor(IDS.W1);
    expect(rows.filter(r => r.template === 'interview_reminder_2h')).toHaveLength(1);
    expect(rows.filter(r => r.template === 'account_verified')).toHaveLength(2);
  });
});
