import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// WAVE4-L2-review R2: pre-deploy migrations run next to the live app, so a migration that waits for a lock must
// give up quickly instead of queueing every request behind it. The migrate command sets lock_timeout itself.
const { withLockTimeout } = createRequire(import.meta.url)('../../../db/migrate.cjs') as {
  withLockTimeout: (url: string) => string;
};
const params = (url: string) => Object.fromEntries(new URL(url).searchParams);

describe('db:migrate lock_timeout (R2)', () => {
  it('adds lock_timeout=5s to an owner URL that has none, keeping what is there', () => {
    const url = withLockTimeout('postgres://postgres:p%40ss@postgres.railway.internal:5432/railway?sslmode=disable');
    expect(params(url)).toEqual({ sslmode: 'disable', lock_timeout: '5s' });
    expect(url.startsWith('postgres://postgres:p%40ss@postgres.railway.internal:5432/railway?')).toBe(true);
  });

  it('adds it to a URL with no query at all', () => {
    expect(params(withLockTimeout('postgres://u:p@h:5432/db'))).toEqual({ lock_timeout: '5s' });
  });

  it('leaves an explicit lock_timeout alone, in either form', () => {
    expect(params(withLockTimeout('postgres://u:p@h/db?lock_timeout=30s'))).toEqual({ lock_timeout: '30s' });
    expect(params(withLockTimeout('postgres://u:p@h/db?options=-c%20lock_timeout%3D10s'))).toEqual({ options: '-c lock_timeout=10s' });
  });

  it('refuses something that is not a postgres URL, without echoing it', () => {
    expect(() => withLockTimeout('mysql://secret@h/db')).toThrow(/MIGRATION_DATABASE_URL must be a postgres:\/\/ URL$/);
  });
});
