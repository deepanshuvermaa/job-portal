import { sql } from 'kysely';
import type { Executor } from '../db/db';
import type { JsonValue } from '../db/database.types';
import type { UserRole } from './templates';
import type { Language } from './types';

export const BATCH_SIZE = 50;
/** A claimed row is hidden from other dispatchers this long; a crashed dispatcher's rows come back after it. */
export const LEASE_SECONDS = 120;

export interface ClaimedRow {
  id: string;
  user_id: string;
  template: string;
  params: JsonValue;
  attempts: number;
  in_app_at: Date | string | null;
}

/** Leases up to one batch of due rows (of the given templates only, if any). SKIP LOCKED lets two dispatchers take disjoint rows. */
export async function claimDue(db: Executor, now: Date, templates?: string[]): Promise<ClaimedRow[]> {
  return db.transaction().execute(trx =>
    trx
      .updateTable('notification_outbox')
      .set({ next_attempt_at: new Date(now.getTime() + LEASE_SECONDS * 1000).toISOString() })
      .where('id', 'in', qb =>
        qb
          .selectFrom('notification_outbox')
          .select('id')
          .where('status', '=', 'pending')
          .where('next_attempt_at', '<=', now)
          .$if(templates !== undefined, q => q.where('template', 'in', templates ?? []))
          .orderBy('next_attempt_at')
          .limit(BATCH_SIZE)
          .forUpdate()
          .skipLocked(),
      )
      .returning(['id', 'user_id', 'template', 'params', 'attempts', 'in_app_at'])
      .execute() as Promise<ClaimedRow[]>,
  );
}

/**
 * Gives claimed rows back before their lease ends, so another dispatcher may take them now: each is due again at `at`.
 * Only rows still pending move.
 */
export async function releaseRows(db: Executor, ids: string[], at: Date): Promise<void> {
  if (ids.length === 0) return;
  await db.updateTable('notification_outbox').set({ next_attempt_at: at.toISOString() }).where('id', 'in', ids).where('status', '=', 'pending').execute();
}

export interface RecipientContext {
  userId: string;
  phone: string;
  role: UserRole;
  language: Language;
  whatsapp: boolean;
  push: boolean;
  smsFallback: boolean;
  quietStart: string;
  quietEnd: string;
  pushTokens: string[];
}

/** Recipient, effective preferences (defaults when no row) and push tokens for the claimed rows' users. */
export async function loadRecipients(db: Executor, userIds: string[]): Promise<Map<string, RecipientContext>> {
  if (userIds.length === 0) return new Map();
  const users = await db
    .selectFrom('users as u')
    .leftJoin('notification_preferences as p', 'p.user_id', 'u.id')
    .select([
      'u.id', 'u.phone', 'u.role', 'u.language', 'u.whatsapp_opt_in',
      'p.whatsapp', 'p.push', 'p.sms_fallback', 'p.quiet_start', 'p.quiet_end',
    ])
    .where('u.id', 'in', userIds)
    .where('u.deleted_at', 'is', null)
    .where('u.is_active', '=', true)
    .execute();
  const tokens = await db.selectFrom('push_tokens').select(['user_id', 'token']).where('user_id', 'in', userIds).execute();
  const result = new Map<string, RecipientContext>();
  for (const u of users) {
    result.set(u.id, {
      userId: u.id,
      phone: u.phone.replace(/^\+?91/, ''),
      role: u.role as UserRole,
      language: u.language === 'hi' ? 'hi' : 'en',
      whatsapp: u.whatsapp ?? u.whatsapp_opt_in,
      push: u.push ?? true,
      smsFallback: u.sms_fallback ?? true,
      quietStart: u.quiet_start ?? '21:00',
      quietEnd: u.quiet_end ?? '08:00',
      pushTokens: tokens.filter(t => t.user_id === u.id).map(t => t.token),
    });
  }
  return result;
}

export interface InAppRow {
  type: string;
  title: string;
  message: string;
  link: string;
  metadata: Record<string, JsonValue>;
}

/** Writes the in-app notification once per outbox row: the marker and the row commit together. */
export async function writeInApp(db: Executor, row: ClaimedRow, inApp: InAppRow): Promise<void> {
  await db.transaction().execute(async trx => {
    const marked = await trx
      .updateTable('notification_outbox')
      .set({ in_app_at: sql`now()` })
      .where('id', '=', row.id)
      .where('in_app_at', 'is', null)
      .executeTakeFirst();
    if (marked.numUpdatedRows === 0n) return;
    await trx
      .insertInto('notifications')
      .values({
        user_id: row.user_id,
        type: inApp.type,
        title: inApp.title,
        message: inApp.message,
        link: inApp.link,
        metadata: JSON.stringify(inApp.metadata),
      })
      .execute();
  });
}

export type Outcome =
  | { status: 'sent' }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; error: string }
  | { status: 'retry'; error: string; attempts: number; nextAttemptAt: Date }
  | { status: 'defer'; nextAttemptAt: Date };

/** Records the result. Only a still-pending row changes, so a stale lease cannot overwrite a newer result. */
export async function recordOutcome(db: Executor, id: string, outcome: Outcome): Promise<void> {
  const base = db.updateTable('notification_outbox').where('id', '=', id).where('status', '=', 'pending');
  switch (outcome.status) {
    case 'sent':
      await base.set({ status: 'sent', sent_at: sql`now()`, last_error: null, attempts: sql`attempts + 1` }).execute();
      return;
    case 'skipped':
      await base.set({ status: 'skipped', last_error: outcome.reason }).execute();
      return;
    case 'failed':
      await base.set({ status: 'failed', last_error: outcome.error, attempts: sql`attempts + 1` }).execute();
      return;
    case 'retry':
      await base.set({ attempts: outcome.attempts, last_error: outcome.error, next_attempt_at: outcome.nextAttemptAt.toISOString() }).execute();
      return;
    case 'defer':
      await base.set({ next_attempt_at: outcome.nextAttemptAt.toISOString() }).execute();
  }
}

export async function deleteTokens(db: Executor, tokens: string[]): Promise<void> {
  if (tokens.length > 0) await db.deleteFrom('push_tokens').where('token', 'in', tokens).execute();
}
