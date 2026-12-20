/**
 * Database project only: gives each test file its own PostgreSQL 16 database, cloned from the
 * migrated template created in global-setup.ts.
 */
import pg from 'pg';
import { afterAll, inject } from 'vitest';

async function createDatabase(adminUrl: string, template: string, name: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE ${name} TEMPLATE ${template}`);
      return;
    } catch (err) {
      // Concurrent clones of one template can collide briefly.
      if (attempt >= 20 || !/being accessed by other users/.test((err as Error).message)) throw err;
      await new Promise(resolve => setTimeout(resolve, 100 * attempt));
    } finally {
      await admin.end();
    }
  }
}

const adminUrl = inject('pgAdminUrl');
const databaseName = `t_${process.pid}_${Math.random().toString(36).slice(2, 10)}`;
await createDatabase(adminUrl, inject('pgTemplateDb'), databaseName);
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
process.env.DATABASE_URL = databaseUrl.toString();

afterAll(async () => {
  const { db } = await import('../src/platform/db/db');
  await db.destroy();
});

