/**
 * Production must run as the least-privilege app role (db/ops/create_app_role.sql), never as the database owner:
 * the append-only revokes on the credit ledger and admin log only bind a role that does not own them. Railway's
 * default database reference is the owner URL, so this is checked at boot (WAVE4-L2-review R3).
 */
import { sql } from 'kysely';
import type { Executor } from './db';

export interface RoleFacts {
  role: string;
  superuser: boolean;
  /** Public tables this role owns, directly or through a role it inherits. */
  ownedTables: number;
}

export async function readRoleFacts(conn: Executor): Promise<RoleFacts> {
  const { rows } = await sql<RoleFacts>`
    select current_user::text as role,
           r.rolsuper as superuser,
           (select count(*)::int from pg_tables t
             where t.schemaname = 'public' and pg_has_role(current_user, t.tableowner, 'USAGE')) as "ownedTables"
      from pg_roles r where r.rolname = current_user`.execute(conn);
  return rows[0];
}

/** Why this connection must not serve production, or null. Names the role only, never the URL. */
export function leastPrivilegeProblem(facts: RoleFacts): string | null {
  const fix = 'Point it at the localjobs_app role (DEPLOY.md, step 1); the owner URL belongs only in MIGRATION_DATABASE_URL.';
  if (facts.superuser) return `DATABASE_URL connects as "${facts.role}", a superuser. ${fix}`;
  if (facts.ownedTables > 0) return `DATABASE_URL connects as "${facts.role}", which owns ${facts.ownedTables} public tables. ${fix}`;
  return null;
}

/** Throws (failing the boot) when the connection is the owner or a superuser. */
export async function assertLeastPrivilegeRole(conn: Executor): Promise<void> {
  const problem = leastPrivilegeProblem(await readRoleFacts(conn));
  if (problem) throw new Error(problem);
}
