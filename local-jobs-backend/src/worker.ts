/**
 * A worker-only process: the scheduler and background tasks without the API. Launch runs everything in server.ts;
 * this is for a later split (an extra API replica sets RUN_WORKER=false, and this runs once). `node dist/worker.js`.
 */
import { startBackground } from './background';
import { db } from './platform/db/db';
import { assertLeastPrivilegeRole } from './platform/db/role-check';
import { isProduction } from './platform/config';
import { logger } from './platform/logger';
import { whenIdle } from './platform/queue';
import { gracefulShutdown } from './platform/runtime/lifecycle';
import { initSentry } from './platform/sentry';

initSentry();

async function main(): Promise<void> {
  if (isProduction()) await assertLeastPrivilegeRole(db);
  const scheduler = await startBackground();
  const shutdown = gracefulShutdown(
    [
      { name: 'scheduler', stop: () => scheduler.stop() },
      { name: 'queue', stop: whenIdle },
      { name: 'db', stop: () => db.destroy() },
    ],
    { log: logger },
  );
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', err => {
  logger.fatal({ err }, 'unhandled promise rejection');
  process.exit(1);
});

main().catch(err => {
  logger.fatal({ err }, 'worker failed to start');
  process.exit(1);
});
