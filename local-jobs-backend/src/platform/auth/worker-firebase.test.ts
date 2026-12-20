import { describe, expect, it, vi } from 'vitest';

// #4: the worker runs account erasure (process-deletions), which deletes the Firebase Auth user. Without Firebase
// initialised in that process, deleteFirebaseUser answers 'unconfigured' and the step is skipped on every run.
const initFirebase = vi.fn();
vi.mock('./firebase', () => ({ initFirebase }));
vi.mock('../sentry', () => ({ initSentry: vi.fn() }));
vi.mock('../db/db', () => ({ db: {} }));
vi.mock('../../jobs/runtime/loader', () => ({ loadJobs: vi.fn(async () => []) }));
vi.mock('../../jobs/runtime/scheduler', () => ({ startScheduler: vi.fn(() => ({ stop: vi.fn(async () => undefined) })) }));

describe('worker boot (#4)', () => {
  it('initialises Firebase Admin before any job runs', async () => {
    const { startScheduler } = await import('../../jobs/runtime/scheduler');
    await import('../../worker');
    await vi.waitFor(() => expect(startScheduler).toHaveBeenCalled());
    expect(initFirebase).toHaveBeenCalledTimes(1);
    expect(initFirebase.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(startScheduler).mock.invocationCallOrder[0]);
  });
});
