import type { Executor } from '../db/db';
import type { NotificationCatalog, NotificationTemplate } from './catalog';

export interface OutboxEntry<T extends NotificationTemplate> {
  userId: string;
  template: T;
  params: NotificationCatalog[T];
  /** Enqueue at most once per (user, template, dedupeKey), e.g. the interview id for a reminder. */
  dedupeKey?: string;
}

/**
 * Records a notification in the outbox. Pass the transaction that makes the change the
 * notification announces, so both commit or neither does; the worker delivers it later.
 */
export async function enqueueNotification<T extends NotificationTemplate>(executor: Executor, entry: OutboxEntry<T>): Promise<void> {
  await executor
    .insertInto('notification_outbox')
    .values({ user_id: entry.userId, template: entry.template, params: entry.params, dedupe_key: entry.dedupeKey ?? null })
    .onConflict(oc => oc.columns(['user_id', 'template', 'dedupe_key']).where('dedupe_key', 'is not', null).doNothing())
    .execute();
}
