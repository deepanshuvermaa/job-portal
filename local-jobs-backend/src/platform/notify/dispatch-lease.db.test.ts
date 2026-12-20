/**
 * #9: the dispatcher leases a batch of outbox rows for LEASE_SECONDS. A row it is still working on after the lease
 * ends can be claimed by a second dispatcher and sent twice. The dispatcher must not start a row that could outlive
 * the lease, and a stuck channel must not be able to stretch a row past its bound.
 */
import { describe, expect, it } from 'vitest';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { logger } from '../logger';
import { CHANNEL_TIMEOUT_MS, dispatchDue, ROW_WORST_CASE_MS } from './dispatch';
import { BATCH_SIZE, LEASE_SECONDS } from './dispatch-repository';
import { enqueueNotification } from './enqueue';
import type { Channel, Notifier } from './types';

useSeededDatabase();

const NOON = new Date('2026-12-20T12:00:00+05:30');

async function due(count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await enqueueNotification(db, { userId: IDS.W1, template: 'hired', params: { applicationId: `a-${i}`, jobTitle: 'Driver' }, dedupeKey: `a-${i}` });
  }
  await db.updateTable('notification_outbox').set({ next_attempt_at: new Date(0) }).execute();
}
const sender = (channel: Channel, sent: string[], send: () => Promise<object> = async () => ({})): Notifier => ({
  channel,
  send: async (_to, message) => {
    sent.push(`${channel}:${message.title}`);
    return send();
  },
});
const pending = () => db.selectFrom('notification_outbox').select(['status', 'next_attempt_at']).where('status', '=', 'pending').execute();

describe('#9 the claim fits its batch', () => {
  it('never starts a row it could not finish before the lease ends, and hands the rest back at once', async () => {
    await db.insertInto('notification_preferences').values({ user_id: IDS.W1, whatsapp: true }).execute();
    await due(3);
    const sent: string[] = [];
    // Every row takes its worst case, so the lease runs out after the first.
    let t = NOON.getTime();
    const clock = () => new Date((t += ROW_WORST_CASE_MS + 1));
    const summary = await dispatchDue({ db, notifiers: [sender('whatsapp', sent)], now: NOON, log: logger, clock });
    // Row 1 starts 45 s in (75 s of lease left); row 2 would start 90 s in with 30 s left, less than one row's bound.
    expect(summary).toEqual({ claimed: 3, sent: 1 });
    expect(sent).toHaveLength(1);
    const left = await pending();
    expect(left).toHaveLength(2);
    // Handed back for another dispatcher to take now, not after the lease.
    for (const row of left) expect(row.next_attempt_at.getTime()).toBeLessThanOrEqual(t);
  });

  it('bounds a row: the lease holds every row it lets start at its worst case', () => {
    expect(ROW_WORST_CASE_MS).toBeGreaterThanOrEqual(3 * CHANNEL_TIMEOUT_MS);
    expect(LEASE_SECONDS * 1000).toBeGreaterThan(ROW_WORST_CASE_MS);
    expect(BATCH_SIZE).toBeGreaterThan(0);
  });

  it('a channel that hangs is abandoned after CHANNEL_TIMEOUT_MS and the next channel is tried', async () => {
    await db.insertInto('notification_preferences').values({ user_id: IDS.W1, whatsapp: true, sms_fallback: true }).execute();
    await due(1);
    const sent: string[] = [];
    const summary = await dispatchDue({
      db, now: NOON, log: logger, channelTimeoutMs: 50,
      notifiers: [sender('whatsapp', sent, () => new Promise(() => undefined)), sender('sms', sent)],
    });
    expect(summary).toEqual({ claimed: 1, sent: 1 });
    expect(sent.map(s => s.split(':')[0])).toEqual(['whatsapp', 'sms']);
  });
});
