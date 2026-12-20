import type { Insertable } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import type { Subscriptions } from '../../platform/db/database.types';

const SUBSCRIPTION_COLUMNS = [
  'id',
  'employer_id',
  'plan',
  'credits_per_month',
  'max_active_jobs',
  'price',
  'status',
  'started_at',
  'expires_at',
  'created_at',
] as const;

export function findActive(employerId: string, conn: Executor = db) {
  return conn
    .selectFrom('subscriptions')
    .select(SUBSCRIPTION_COLUMNS)
    .where('employer_id', '=', employerId)
    .where('status', '=', 'active')
    .orderBy('created_at', 'desc')
    .executeTakeFirst();
}

export function insert(values: Insertable<Subscriptions>, conn: Executor) {
  return conn.insertInto('subscriptions').values(values).returning(SUBSCRIPTION_COLUMNS).executeTakeFirstOrThrow();
}

/** Locks the employer's active subscriptions for the rest of the transaction. */
export function lockActive(employerId: string, conn: Executor) {
  return conn
    .selectFrom('subscriptions')
    .select(['id', 'plan'])
    .where('employer_id', '=', employerId)
    .where('status', '=', 'active')
    .forUpdate()
    .execute();
}

export async function expire(subscriptionIds: string[], conn: Executor): Promise<void> {
  if (subscriptionIds.length === 0) return;
  await conn.updateTable('subscriptions').set({ status: 'expired' }).where('id', 'in', subscriptionIds).execute();
}
