import { describe, expect, it } from 'vitest';
import { db, useSeededDatabase } from '../../test/helpers/db-test';
import { IDS } from '../../test/helpers/fixtures';
import { enqueueNotification } from '../platform/notify/enqueue';
import { logger } from '../platform/logger';
import job from './dispatch-notifications.job';

useSeededDatabase();

describe('dispatch-notifications job', () => {
  it('is named after its file, runs every 30 seconds and claims one period per slot', () => {
    expect(job.name).toBe('dispatch-notifications');
    expect(job.schedule).toBe('*/30 * * * * *');
    expect(job.period(new Date('2026-12-20T09:30:07.500Z'))).toBe('2026-12-20T09:30:00.000Z');
    expect(job.period(new Date('2026-12-20T09:30:29.999Z'))).toBe('2026-12-20T09:30:00.000Z');
    expect(job.period(new Date('2026-12-20T09:30:30.000Z'))).toBe('2026-12-20T09:30:30.000Z');
  });

  it('delivers due notifications through the configured channels (console in tests)', async () => {
    await enqueueNotification(db, { userId: IDS.W1, template: 'hired', params: { applicationId: 'a-1', jobTitle: 'Driver' } });
    await db.updateTable('notification_outbox').set({ next_attempt_at: new Date(0) }).execute();
    // 12:00 IST, outside quiet hours.
    await job.run({ db, log: logger, now: new Date('2026-12-20T06:30:30.000Z'), periodKey: 'p' });
    const [row] = await db.selectFrom('notification_outbox').select('status').execute();
    expect(row?.status).toBe('sent');
  });
});
