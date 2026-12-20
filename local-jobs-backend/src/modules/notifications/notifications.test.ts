import { describe, expect, it } from 'vitest';
import { as, db, settled, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { whenIdle } from '../../platform/queue';
import { notify } from './service';

useSeededDatabase();

const isRead = async (id: string) =>
  (await db.selectFrom('notifications').select('is_read').where('id', '=', id).executeTakeFirstOrThrow()).is_read;

describe('notifications are scoped to their owner (§3.2 note)', () => {
  it('does not let another user mark a notification read', async () => {
    expect((await as('employer').put(`/api/notifications/${IDS.N1}/read`)).status).toBe(404);
    expect(await isRead(IDS.N1)).toBe(false);
    expect((await as('worker').put(`/api/notifications/${IDS.N1}/read`)).status).toBe(200);
    expect(await isRead(IDS.N1)).toBe(true);
  });

  it('lists only the caller’s notifications and marks only theirs as read', async () => {
    const res = await as('worker').get('/api/notifications');
    expect(res.body.data.map((n: { id: string }) => n.id)).toEqual([IDS.N1]);
    await as('worker').put('/api/notifications/read-all');
    expect(await isRead(IDS.N2)).toBe(false);
  });
});

describe('GET/PUT /api/notifications/preferences', () => {
  it('returns the defaults before anything is saved, with WhatsApp following the user’s opt-in', async () => {
    const res = await as('worker').get('/api/notifications/preferences');
    expect(res.body.data).toEqual({ whatsapp: false, push: true, sms_fallback: true, quiet_start: '21:00', quiet_end: '08:00' });
  });

  it('saves the choice, mirrors WhatsApp into users.whatsapp_opt_in and reads it back', async () => {
    const prefs = { whatsapp: true, push: false, sms_fallback: false, quiet_start: '22:30', quiet_end: '07:00' };
    const res = await as('worker').put('/api/notifications/preferences').send(prefs);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(prefs);
    expect((await as('worker').get('/api/notifications/preferences')).body.data).toEqual(prefs);
    const user = await db.selectFrom('users').select(['whatsapp_opt_in', 'whatsapp_opt_in_at']).where('id', '=', IDS.W1).executeTakeFirstOrThrow();
    expect(user.whatsapp_opt_in).toBe(true);
    expect(user.whatsapp_opt_in_at).not.toBeNull();
    await as('worker').put('/api/notifications/preferences').send({ ...prefs, whatsapp: false });
    expect((await db.selectFrom('users').select('whatsapp_opt_in').where('id', '=', IDS.W1).executeTakeFirstOrThrow()).whatsapp_opt_in).toBe(false);
  });

  it('only ever changes the caller’s own preferences', async () => {
    await as('worker').put('/api/notifications/preferences').send({ whatsapp: true, push: true, sms_fallback: true, quiet_start: '21:00', quiet_end: '08:00' });
    expect(await db.selectFrom('notification_preferences').select('user_id').execute()).toEqual([{ user_id: IDS.W1 }]);
  });

  it.each([
    [{ whatsapp: 'yes', push: true, sms_fallback: true, quiet_start: '21:00', quiet_end: '08:00' }],
    [{ whatsapp: true, push: true, sms_fallback: true, quiet_start: '25:00', quiet_end: '08:00' }],
    [{ whatsapp: true, push: true, sms_fallback: true, quiet_start: '21:00' }],
    [{ whatsapp: true, push: true, sms_fallback: true, quiet_start: '21:00', quiet_end: '08:00', user_id: IDS.W2 }],
  ])('rejects an invalid body with 400: %j', async body => {
    const res = await as('worker').put('/api/notifications/preferences').send(body);
    expect([res.status, res.body.code]).toEqual([400, 'VALIDATION_ERROR']);
  });
});

describe('POST/DELETE /api/notifications/push-tokens', () => {
  const token = 'fcm-token-0123456789abcdefghij';
  const tokensOf = () => db.selectFrom('push_tokens').select(['user_id', 'token', 'platform']).execute();

  it('registers a token once however often the app registers it', async () => {
    expect((await as('worker').post('/api/notifications/push-tokens').send({ token })).status).toBe(201);
    await as('worker').post('/api/notifications/push-tokens').send({ token });
    expect(await tokensOf()).toEqual([{ user_id: IDS.W1, token, platform: 'web' }]);
  });

  it('moves a token to whoever registers it next, as on a shared phone', async () => {
    await as('worker').post('/api/notifications/push-tokens').send({ token });
    await as('otherWorker').post('/api/notifications/push-tokens').send({ token });
    expect(await tokensOf()).toEqual([{ user_id: IDS.W2, token, platform: 'web' }]);
  });

  it('removes only the caller’s own token', async () => {
    await as('worker').post('/api/notifications/push-tokens').send({ token });
    await as('otherWorker').delete('/api/notifications/push-tokens').send({ token });
    expect(await tokensOf()).toHaveLength(1);
    expect((await as('worker').delete('/api/notifications/push-tokens').send({ token })).status).toBe(200);
    expect(await tokensOf()).toEqual([]);
  });

  it('rejects a missing or implausible token', async () => {
    expect((await as('worker').post('/api/notifications/push-tokens').send({})).status).toBe(400);
    expect((await as('worker').post('/api/notifications/push-tokens').send({ token: 'short' })).status).toBe(400);
  });
});

describe('notify() hands off to the outbox', () => {
  it('enqueues a generic notice instead of writing the in-app row itself', async () => {
    notify(IDS.W1, { type: 'job_approved', title: 'Job approved', message: 'Driver is now live', metadata: { job_id: IDS.J1 } });
    await whenIdle();
    expect(await db.selectFrom('notification_outbox').select(['user_id', 'template', 'status', 'params']).execute()).toEqual([
      {
        user_id: IDS.W1,
        template: 'generic_notice',
        status: 'pending',
        params: { type: 'job_approved', title: 'Job approved', message: 'Driver is now live', link: null, metadata: { job_id: IDS.J1 } },
      },
    ]);
    expect(await db.selectFrom('notifications').select('id').where('type', '=', 'job_approved').execute()).toEqual([]);
  });

  it('reaches the inbox once the dispatcher has run, and the list API shows it', async () => {
    notify([IDS.W1, IDS.W2], { type: 'job_approved', title: 'Job approved', message: 'Driver is now live' });
    await settled();
    const res = await as('worker').get('/api/notifications');
    expect(res.body.data.map((n: { type: string }) => n.type)).toContain('job_approved');
    expect(res.body.data.find((n: { type: string }) => n.type === 'job_approved')).toMatchObject({ is_read: false, link: '/worker/dashboard' });
  });
});
