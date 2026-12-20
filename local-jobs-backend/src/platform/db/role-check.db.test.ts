import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from './db';
import { leastPrivilegeProblem, readRoleFacts } from './role-check';

// WAVE4-L2-review R3: Railway offers the owner URL by default. If DATABASE_URL is the owner or a superuser, the
// least-privilege role and the append-only revokes mean nothing, so production refuses to boot.
const factsAs = (role: string) =>
  db.transaction().execute(async trx => {
    await sql`set local role ${sql.id(role)}`.execute(trx);
    return readRoleFacts(trx);
  });

beforeAll(async () => {
  await sql`drop role if exists r3_app`.execute(db);
  await sql`drop role if exists r3_heir`.execute(db);
  await sql`create role r3_app nologin`.execute(db);
  await sql`create role r3_heir nologin`.execute(db);
  // A role that inherits the table owner's rights is as good as the owner.
  await sql`grant ${sql.id((await sql<{ owner: string }>`select tableowner as owner from pg_tables where schemaname = 'public' and tablename = 'users'`.execute(db)).rows[0].owner)} to r3_heir`.execute(db);
});
afterAll(async () => {
  await sql`drop role if exists r3_heir`.execute(db);
  await sql`drop role if exists r3_app`.execute(db);
});

describe('production database role check (R3)', () => {
  it('flags a superuser connection, naming the role but nothing secret', async () => {
    const facts = await readRoleFacts(db);
    expect(facts.superuser).toBe(true);
    expect(leastPrivilegeProblem(facts)).toMatch(new RegExp(`^DATABASE_URL connects as "${facts.role}", a superuser`));
  });

  it('flags a role that owns (or inherits the owner of) the public tables', async () => {
    const facts = await factsAs('r3_heir');
    expect(facts).toMatchObject({ role: 'r3_heir', superuser: false });
    expect(facts.ownedTables).toBeGreaterThan(10);
    expect(leastPrivilegeProblem(facts)).toMatch(/owns \d+ public tables/);
  });

  it('accepts a plain role that owns nothing', async () => {
    const facts = await factsAs('r3_app');
    expect(facts).toEqual({ role: 'r3_app', superuser: false, ownedTables: 0 });
    expect(leastPrivilegeProblem(facts)).toBeNull();
  });
});
