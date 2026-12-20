import { describe, expect, it } from 'vitest';
import { db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { logger } from '../logger';
import { BACKOFF_MINUTES, dispatchDue } from './dispatch';
import { enqueueNotification } from './enqueue';
import type { Channel, Notifier, Recipient, RenderedMessage } from './types';
import { NotifyError } from './types';

useSeededDatabase();

const ist = (hhmm: string, day = 20) => new Date(`2026-12-${String(day).padStart(2, '0')}T${hhmm}:00+05:30`);
const NOON = ist('12:00');
const NIGHT = ist('23:00');

interface Call {
  channel: Channel;
  to: Recipient;
  message: RenderedMessage;
}

function fake(channel: Channel, calls: Call[], behaviour: (to: Recipient) => Promise<{ invalidTokens?: string[] }> | { invalidTokens?: string[] } = () => ({})): Notifier {
  return {
    channel,
    send: async (to, message) => {
      calls.push({ channel, to, message });
      return behaviour(to);
    },
  };
}
const failing = (): never => {
  throw new NotifyError('whatsapp', 'provider answered 500');
};

const hired = { applicationId: 'a-1', jobTitle: 'Driver' };
const application = { applicationId: 'a-1', jobTitle: 'Driver', workerName: 'Asha' };

async function enqueueDue<T extends 'hired' | 'application_received' | 'interview_reminder_2h'>(
  userId: string,
  template: T,
  params: T extends 'hired' ? typeof hired : T extends 'application_received' ? typeof application : { interviewId: string; jobTitle: string; scheduledAt: string },
  dedupeKey?: string,
) {
  await enqueueNotification(db, { userId, template, params: params as never, dedupeKey });
  await db.updateTable('notification_outbox').set({ next_attempt_at: new Date(0) }).where('status', '=', 'pending').where('attempts', '=', 0).execute();
}

const prefs = (userId: string, values: Partial<{ whatsapp: boolean; push: boolean; sms_fallback: boolean }>) =>
  db.insertInto('notification_preferences').values({ user_id: userId, ...values }).execute();
const addToken = (userId: string, token = 'tok-1') => db.insertInto('push_tokens').values({ user_id: userId, token }).execute();
const outbox = () => db.selectFrom('notification_outbox').selectAll().orderBy('created_at').execute();
const inApp = (userId: string) => db.selectFrom('notifications').selectAll().where('user_id', '=', userId).where('id', 'not in', [IDS.N1, IDS.N2]).execute();
const run = (notifiers: Notifier[], now = NOON, only?: string[]) => dispatchDue({ db, notifiers, now, log: logger, only });

describe('dispatcher: delivery and the in-app row', () => {
  it('sends on WhatsApp for an opted-in user and writes one in-app row with the params and deep link', async () => {
    await prefs(IDS.W1, { whatsapp: true });
    await enqueueDue(IDS.W1, 'application_received', application);
    const calls: Call[] = [];
    const summary = await run([fake('whatsapp', calls), fake('push', calls)]);
    expect(summary).toEqual({ claimed: 1, sent: 1 });
    expect(calls.map(c => c.channel)).toEqual(['whatsapp']);
    expect(calls[0]?.message.whatsapp).toEqual({ name: 'lj_application_received', variables: ['Asha', 'Driver'] });
    expect(calls[0]?.to).toMatchObject({ userId: IDS.W1, phone: '9000000001', language: 'en' });
    const [row] = await outbox();
    expect(row).toMatchObject({ status: 'sent', attempts: 1, last_error: null });
    expect(row?.sent_at).not.toBeNull();
    const notes = await inApp(IDS.W1);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      type: 'application_received',
      title: 'New application',
      link: '/worker/applications',
      is_read: false,
      metadata: { ...application, template: 'application_received', deep_link: '/worker/applications' },
    });
  });

  it('renders in the user’s language', async () => {
    await db.updateTable('users').set({ language: 'hi' }).where('id', '=', IDS.W1).execute();
    await enqueueDue(IDS.W1, 'hired', hired);
    await run([fake('console', [])]);
    expect((await inApp(IDS.W1))[0]?.title).toBe('नौकरी पक्की हुई');
  });

  it('follows the channel order, falling back when a channel fails', async () => {
    await prefs(IDS.W1, { whatsapp: true });
    await addToken(IDS.W1);
    await enqueueDue(IDS.W1, 'application_received', application);
    const calls: Call[] = [];
    await run([fake('whatsapp', calls, failing), fake('push', calls)]);
    expect(calls.map(c => c.channel)).toEqual(['whatsapp', 'push']);
    expect((await outbox())[0]?.status).toBe('sent');
  });

  it('uses SMS only as a last resort and only for interview and hire templates', async () => {
    await prefs(IDS.W1, { whatsapp: true, push: false });
    const calls: Call[] = [];
    const notifiers = [fake('whatsapp', calls, failing), fake('sms', calls)];
    await enqueueDue(IDS.W1, 'application_received', application);
    await run(notifiers);
    expect(calls.map(c => c.channel)).toEqual(['whatsapp']);

    calls.length = 0;
    await enqueueDue(IDS.W1, 'hired', hired);
    await run(notifiers);
    expect(calls.map(c => c.channel)).toEqual(['whatsapp', 'sms']);
    expect((await outbox()).find(r => r.template === 'hired')?.status).toBe('sent');
  });

  it('forgets push tokens the provider reports as dead', async () => {
    await addToken(IDS.W1, 'tok-live');
    await addToken(IDS.W1, 'tok-dead');
    await enqueueDue(IDS.W1, 'hired', hired);
    await run([fake('push', [], () => ({ invalidTokens: ['tok-dead'] }))]);
    expect((await db.selectFrom('push_tokens').select('token').execute()).map(t => t.token)).toEqual(['tok-live']);
  });

  it('does not send to a user without a registered device on push-only', async () => {
    await prefs(IDS.W1, { whatsapp: false });
    await enqueueDue(IDS.W1, 'hired', hired);
    const calls: Call[] = [];
    await run([fake('push', calls)]);
    expect(calls).toEqual([]);
    expect((await outbox())[0]).toMatchObject({ status: 'skipped', last_error: 'no_channel' });
  });
});

describe('dispatcher: retries with backoff', () => {
  it('retries after 1, 5, 30 and 120 minutes, then fails on the fifth attempt, with one in-app row', async () => {
    await enqueueDue(IDS.W1, 'hired', hired);
    const notifier = fake('console', [], failing);
    let now = NOON;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await run([notifier], now);
      const [row] = await outbox();
      expect(row).toMatchObject({ status: 'pending', attempts: attempt, last_error: 'whatsapp: provider answered 500' });
      expect(row?.next_attempt_at.getTime() - now.getTime()).toBe((BACKOFF_MINUTES[attempt - 1] as number) * 60_000);
      now = row?.next_attempt_at as Date;
    }
    await run([notifier], now);
    expect((await outbox())[0]).toMatchObject({ status: 'failed', attempts: 5 });
    expect(await inApp(IDS.W1)).toHaveLength(1);
  });

  it('leaves a row alone until it is due', async () => {
    await enqueueDue(IDS.W1, 'hired', hired);
    await db.updateTable('notification_outbox').set({ next_attempt_at: new Date(NOON.getTime() + 60_000) }).execute();
    const calls: Call[] = [];
    expect(await run([fake('console', calls)])).toEqual({ claimed: 0, sent: 0 });
    expect(calls).toEqual([]);
  });

  it('fails a row whose template does not exist instead of retrying forever', async () => {
    await db.insertInto('notification_outbox').values({ user_id: IDS.W1, template: 'retired_template', params: {}, next_attempt_at: new Date(0) }).execute();
    await run([fake('console', [])]);
    expect((await outbox())[0]).toMatchObject({ status: 'failed', last_error: 'No notification template named retired_template' });
  });
});

describe('dispatcher: quiet hours', () => {
  it('holds a message until 08:00 IST without spending an attempt, and still writes the in-app row', async () => {
    await enqueueDue(IDS.W1, 'hired', hired);
    const calls: Call[] = [];
    await run([fake('console', calls)], NIGHT);
    expect(calls).toEqual([]);
    const [row] = await outbox();
    expect(row).toMatchObject({ status: 'pending', attempts: 0 });
    expect(row?.next_attempt_at).toEqual(ist('08:00', 21));
    expect(await inApp(IDS.W1)).toHaveLength(1);

    await run([fake('console', calls)], ist('08:00', 21));
    expect(calls).toHaveLength(1);
    expect(await inApp(IDS.W1)).toHaveLength(1);
  });

  it('delivers the T-2h reminder even at night', async () => {
    await enqueueDue(IDS.W1, 'interview_reminder_2h', { interviewId: 'i-1', jobTitle: 'Driver', scheduledAt: ist('01:00', 21).toISOString() });
    const calls: Call[] = [];
    await run([fake('console', calls)], NIGHT);
    expect(calls).toHaveLength(1);
  });

  it('honours the user’s own quiet hours', async () => {
    await db.insertInto('notification_preferences').values({ user_id: IDS.W1, quiet_start: '12:00', quiet_end: '14:00' }).execute();
    await enqueueDue(IDS.W1, 'hired', hired);
    const calls: Call[] = [];
    await run([fake('console', calls)], NOON);
    expect(calls).toEqual([]);
    expect((await outbox())[0]?.next_attempt_at).toEqual(ist('14:00'));
  });
});

describe('dispatcher: opt-out and dedupe', () => {
  it('skips a user who opted out of every channel, but still writes the in-app row', async () => {
    await prefs(IDS.W1, { whatsapp: false, push: false, sms_fallback: false });
    await enqueueDue(IDS.W1, 'hired', hired);
    const calls: Call[] = [];
    await run([fake('whatsapp', calls), fake('push', calls), fake('sms', calls), fake('console', calls)]);
    expect(calls).toEqual([]);
    expect((await outbox())[0]).toMatchObject({ status: 'skipped', last_error: 'opted_out' });
    expect(await inApp(IDS.W1)).toHaveLength(1);
  });

  it('treats WhatsApp as opted out when the user never opted in and set no preferences', async () => {
    await enqueueDue(IDS.W1, 'application_received', application);
    const calls: Call[] = [];
    await run([fake('whatsapp', calls), fake('console', calls)]);
    expect(calls.map(c => c.channel)).toEqual(['console']);
  });

  it('skips a deleted or suspended recipient without an in-app row', async () => {
    await enqueueDue(IDS.DELETED, 'hired', hired);
    await enqueueDue(IDS.BANNED, 'hired', hired);
    const calls: Call[] = [];
    await run([fake('console', calls)]);
    expect(calls).toEqual([]);
    expect((await outbox()).map(r => r.status)).toEqual(['skipped', 'skipped']);
    expect(await inApp(IDS.DELETED)).toEqual([]);
  });

  it('sends a deduped notification once however often it is enqueued', async () => {
    const reminder = { interviewId: 'i-1', jobTitle: 'Driver', scheduledAt: ist('15:00', 21).toISOString() };
    for (let i = 0; i < 3; i += 1) await enqueueDue(IDS.W1, 'interview_reminder_2h', reminder, 'i-1');
    const calls: Call[] = [];
    await run([fake('console', calls)]);
    await run([fake('console', calls)]);
    expect(calls).toHaveLength(1);
    expect(await inApp(IDS.W1)).toHaveLength(1);
  });
});

describe('dispatcher: concurrency', () => {
  it('lets two dispatchers share a backlog without sending anything twice', async () => {
    const total = 60;
    await db
      .insertInto('notification_outbox')
      .values(Array.from({ length: total }, (_, i) => ({ user_id: IDS.W1, template: 'hired', params: { applicationId: `a-${i}`, jobTitle: 'Driver' }, next_attempt_at: new Date(0) })))
      .execute();
    const calls: Call[] = [];
    const slow = fake('console', calls, () => new Promise(resolve => setTimeout(() => resolve({}), 5)));
    const rounds = await Promise.all([run([slow]), run([slow])]);
    expect(rounds[0].claimed + rounds[1].claimed).toBe(total);
    expect(rounds.map(r => r.claimed).every(n => n > 0 && n <= 50)).toBe(true);
    const sentFor = calls.map(c => c.message.template + c.to.userId);
    expect(sentFor).toHaveLength(total);
    const rows = await outbox();
    expect(rows.every(r => r.status === 'sent' && r.attempts === 1)).toBe(true);
    expect(await inApp(IDS.W1)).toHaveLength(total);
  });
});

describe('dispatcher: legacy notify() rows', () => {
  it('delivers a generic notice in-app with the caller’s type and metadata', async () => {
    await enqueueNotification(db, {
      userId: IDS.E1,
      template: 'generic_notice',
      params: { type: 'job_approved', title: 'Job approved', message: 'Driver is now live', link: null, metadata: { job_id: 'j-1' } },
    });
    // A minute ahead: the row is stamped by the database clock, which may run a few ms ahead of this process's clock.
    await run([], new Date(Date.now() + 60_000), ['generic_notice']);
    const [note] = await inApp(IDS.E1);
    expect(note).toMatchObject({ type: 'job_approved', title: 'Job approved', message: 'Driver is now live', link: '/employer/dashboard', metadata: { job_id: 'j-1' } });
  });
});
