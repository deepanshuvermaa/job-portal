/**
 * m3 (wave 4 audit): a ban and a review hide commit together with their audit row, or not at all.
 * A trigger makes the audit insert fail; the change it describes must roll back with it.
 */
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';

useSeededDatabase();

beforeEach(async () => {
  await sql`create function pg_temp_fail_audit() returns trigger language plpgsql as $$
    begin raise exception 'audit store unavailable'; end $$`.execute(db);
  await sql`create trigger fail_audit before insert on public.admin_logs for each row execute function pg_temp_fail_audit()`.execute(db);
});
afterEach(async () => {
  await sql`drop trigger if exists fail_audit on public.admin_logs`.execute(db);
  await sql`drop function if exists pg_temp_fail_audit()`.execute(db);
});

describe('moderation writes its audit row in the same transaction (m3)', () => {
  it('leaves the user unbanned when the audit row cannot be written', async () => {
    const res = await as('admin').put(`/api/admin/users/${IDS.W2}/ban`).send({ reason: 'spam' });
    expect(res.status).toBe(500);
    const user = await db.selectFrom('users').select(['banned_at', 'is_active']).where('id', '=', IDS.W2).executeTakeFirstOrThrow();
    expect(user).toEqual({ banned_at: null, is_active: true });
  });

  it('leaves the review visible when the audit row cannot be written', async () => {
    const res = await as('admin').put(`/api/admin/reviews/${IDS.RV1}/hide`).send({ reason: 'abuse' });
    expect(res.status).toBe(500);
    const review = await db.selectFrom('reviews').select('is_visible').where('id', '=', IDS.RV1).executeTakeFirstOrThrow();
    expect(review.is_visible).not.toBe(false);
  });
});
