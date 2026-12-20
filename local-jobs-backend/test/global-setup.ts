/**
 * Starts PostgreSQL 16 in Docker, applies the dbmate migrations to a template database,
 * and hands its URL to the test workers. Each test file clones the template (see setup.ts).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

export const TEMPLATE_DB = 'localjobs_template';

declare module 'vitest' {
  export interface ProvidedContext {
    pgAdminUrl: string;
    pgTemplateDb: string;
  }
}

function migrationsDir(): string {
  const dir = process.env.DB_MIGRATIONS_DIR ?? path.resolve(__dirname, '../db/migrations');
  if (!existsSync(dir)) {
    throw new Error(`Migrations not found at ${dir}. Set DB_MIGRATIONS_DIR to the dbmate migrations folder.`);
  }
  return dir;
}

/** Runs the `-- migrate:up` section of each dbmate file in name order. */
async function applyMigrations(client: pg.Client, dir: string): Promise<void> {
  const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    const text = readFileSync(path.join(dir, file), 'utf8');
    const up = /--\s*migrate:up([^\n]*)\n([\s\S]*?)(?=^--\s*migrate:down|(?![\s\S]))/m.exec(text);
    if (!up) throw new Error(`${file}: no "-- migrate:up" section`);
    const transactional = !/transaction:false/.test(up[1]);
    try {
      if (transactional) await client.query('BEGIN');
      await client.query(up[2]);
      if (transactional) await client.query('COMMIT');
    } catch (err) {
      if (transactional) await client.query('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
    }
  }
}

let container: StartedPostgreSqlContainer | undefined;

export default async function setup(project: TestProject) {
  const dir = migrationsDir();
  // Durability is irrelevant for throwaway test data; this makes per-test seeding fast.
  container = await new PostgreSqlContainer('postgres:16-alpine')
    .withDatabase('postgres')
    .withCommand(['postgres', '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off'])
    .start();
  const adminUrl = container.getConnectionUri();

  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${TEMPLATE_DB}`);
  await admin.end();

  const templateUrl = new URL(adminUrl);
  templateUrl.pathname = `/${TEMPLATE_DB}`;
  const client = new pg.Client({ connectionString: templateUrl.toString() });
  await client.connect();
  await applyMigrations(client, dir);
  await client.end();

  project.provide('pgAdminUrl', adminUrl);
  project.provide('pgTemplateDb', TEMPLATE_DB);

  return async () => {
    await container?.stop();
  };
}
