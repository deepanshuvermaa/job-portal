import { sql } from 'kysely';
import { db, inTransaction } from '../../platform/db/db';
import type { JsonValue } from '../../platform/db/database.types';
import { enqueueNotification } from '../../platform/notify/enqueue';

const NOTIFICATION_COLUMNS = ['id', 'type', 'title', 'message', 'is_read', 'link', 'metadata', 'created_at'] as const;

export function listForUser(userId: string, limit: number) {
  return db
    .selectFrom('notifications')
    .select(NOTIFICATION_COLUMNS)
    .where('user_id', '=', userId)
    .orderBy('created_at', 'desc')
    .limit(limit)
    .execute();
}

/** Returns false when the notification does not exist or belongs to someone else. */
export async function markRead(notificationId: string, userId: string): Promise<boolean> {
  const result = await db
    .updateTable('notifications')
    .set({ is_read: true })
    .where('id', '=', notificationId)
    .where('user_id', '=', userId)
    .executeTakeFirst();
  return result.numUpdatedRows > 0n;
}

export async function markAllRead(userId: string): Promise<void> {
  await db.updateTable('notifications').set({ is_read: true }).where('user_id', '=', userId).where('is_read', '=', false).execute();
}

export interface NewNotification {
  type: string;
  title: string;
  message: string;
  link?: string;
  metadata?: Record<string, JsonValue>;
}

export interface Preferences {
  whatsapp: boolean;
  push: boolean;
  sms_fallback: boolean;
  quiet_start: string;
  quiet_end: string;
}

const hhmm = (time: string) => time.slice(0, 5);

/** Stored preferences, or the defaults: WhatsApp follows the user's opt-in, push and SMS fallback on, quiet 21:00-08:00. */
export async function getPreferences(userId: string): Promise<Preferences> {
  const row = await db
    .selectFrom('users as u')
    .leftJoin('notification_preferences as p', 'p.user_id', 'u.id')
    .select(['u.whatsapp_opt_in', 'p.whatsapp', 'p.push', 'p.sms_fallback', 'p.quiet_start', 'p.quiet_end'])
    .where('u.id', '=', userId)
    .executeTakeFirstOrThrow();
  return {
    whatsapp: row.whatsapp ?? row.whatsapp_opt_in,
    push: row.push ?? true,
    sms_fallback: row.sms_fallback ?? true,
    quiet_start: hhmm(row.quiet_start ?? '21:00'),
    quiet_end: hhmm(row.quiet_end ?? '08:00'),
  };
}

/** Saves the preferences and keeps users.whatsapp_opt_in (the consent record) in step with the WhatsApp choice. */
export async function savePreferences(userId: string, prefs: Preferences): Promise<void> {
  await inTransaction(async trx => {
    await trx
      .insertInto('notification_preferences')
      .values({ user_id: userId, ...prefs })
      .onConflict(oc => oc.column('user_id').doUpdateSet({ ...prefs, updated_at: sql`now()` }))
      .execute();
    await trx
      .updateTable('users')
      .set({ whatsapp_opt_in: prefs.whatsapp, whatsapp_opt_in_at: sql`case when ${prefs.whatsapp} then now() else null end` })
      .where('id', '=', userId)
      .where('whatsapp_opt_in', '!=', prefs.whatsapp)
      .execute();
  });
}

/** A token identifies a device, so registering it moves it to the signed-in user (shared phones). */
export async function upsertPushToken(userId: string, token: string, platform: string): Promise<void> {
  await db
    .insertInto('push_tokens')
    .values({ user_id: userId, token, platform })
    .onConflict(oc => oc.column('token').doUpdateSet({ user_id: userId, platform, last_seen_at: sql`now()` }))
    .execute();
}

export async function deletePushToken(userId: string, token: string): Promise<void> {
  await db.deleteFrom('push_tokens').where('user_id', '=', userId).where('token', '=', token).execute();
}

/** Queues one generic notification per recipient; the dispatcher writes the in-app row and delivers it. */
export async function enqueueGeneric(userIds: string[], notification: NewNotification): Promise<void> {
  const { type, title, message, link, metadata } = notification;
  for (const userId of userIds) {
    await enqueueNotification(db, { userId, template: 'generic_notice', params: { type, title, message, link: link ?? null, metadata: metadata ?? {} } });
  }
}
