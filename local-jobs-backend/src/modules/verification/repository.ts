import type { Executor } from '../../platform/db/db';

/** Back to the review queue; the admin's earlier reason is cleared because it no longer describes this submission. */
export async function resubmit(table: 'worker_profiles' | 'employer_profiles', userId: string, conn: Executor): Promise<boolean> {
  const rows = await conn
    .updateTable(table)
    .set({ verification_status: 'pending', rejection_code: null, rejection_reason: null })
    .where('user_id', '=', userId)
    .where('verification_status', '=', 'rejected')
    .where('deleted_at', 'is', null)
    .returning('user_id')
    .execute();
  return rows.length > 0;
}
