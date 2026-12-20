/**
 * Shared hooks and helpers for database-backed behaviour tests.
 */
import request from 'supertest';
import { beforeEach } from 'vitest';
import app from '../../src/app';
import { db } from '../../src/platform/db/db';
import { logger } from '../../src/platform/logger';
import { dispatchDue } from '../../src/platform/notify/dispatch';
import { whenIdle } from '../../src/platform/queue';
import { authHeader, seedAll, type Persona } from './fixtures';
import { resetTestState } from './state';

export function useSeededDatabase(): void {
  beforeEach(async () => {
    await resetTestState();
    await seedAll();
  });
}

/** A supertest request authenticated as a persona. */
export function as(persona: Persona) {
  const headers = authHeader(persona) as Record<string, string>;
  return {
    get: (path: string) => request(app).get(path).set(headers),
    post: (path: string) => request(app).post(path).set(headers),
    put: (path: string) => request(app).put(path).set(headers),
    delete: (path: string) => request(app).delete(path).set(headers),
  };
}

export const anonymous = () => request(app);

/**
 * Waits for background work (OCR, view counts, `notify()` hand-offs) to finish, then runs the
 * dispatcher over the legacy `generic_notice` rows so their in-app notifications exist. Rows of
 * catalog templates stay pending for tests that assert on the outbox.
 */
export async function settled(): Promise<void> {
  await whenIdle();
  await dispatchDue({ db, notifiers: [], now: new Date(), log: logger, only: ['generic_notice'] });
}

export { db };
