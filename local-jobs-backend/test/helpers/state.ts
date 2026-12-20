/**
 * Clears process-wide state between tests: the account-status cache and the background queue.
 */
import { clearUserStatusCache } from '../../src/platform/auth/user-status';
import { whenIdle } from '../../src/platform/queue';

export async function resetTestState(): Promise<void> {
  await whenIdle();
  clearUserStatusCache();
}
