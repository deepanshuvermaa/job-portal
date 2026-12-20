/**
 * The one service (DEPLOY.md): the API and the web app on one port, and, unless RUN_WORKER=false, the scheduler and
 * background tasks in the same process. Start with `node dist/server.js`.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import app from './app';
import { startBackground } from './background';
import { config, isProduction } from './platform/config';
import { db } from './platform/db/db';
import { assertLeastPrivilegeRole } from './platform/db/role-check';
import { logger } from './platform/logger';
import { whenIdle } from './platform/queue';
import { gracefulShutdown, type Stoppable } from './platform/runtime/lifecycle';
import { initSentry } from './platform/sentry';

initSentry();

/** Stops accepting connections and waits for requests in flight; idle keep-alive sockets are closed at once. */
const closeServer = (server: Server) =>
  new Promise<void>((resolve, reject) => {
    server.close(err => (err ? reject(err) : resolve()));
    server.closeIdleConnections?.();
  });

async function main(): Promise<void> {
  // A broken image must fail its health check, not go live serving 404s for every page.
  const shell = path.join(config.SITE_DIR, 'index.html');
  if (isProduction() && !existsSync(shell)) throw new Error(`The web app is missing: no index.html in SITE_DIR (${config.SITE_DIR})`);
  // The owner URL would make the least-privilege role and the append-only revokes meaningless (R3).
  if (isProduction()) await assertLeastPrivilegeRole(db);

  const server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT, env: config.NODE_ENV, worker: config.RUN_WORKER }, 'API listening');
  });
  // After listen, so the health check answers while the scheduler's start-up catch-up runs.
  const scheduler = config.RUN_WORKER ? await startBackground() : null;
  if (!scheduler) logger.info('background worker is off in this process (RUN_WORKER=false)');

  const parts: Stoppable[] = [
    { name: 'http', stop: () => closeServer(server) },
    ...(scheduler ? [{ name: 'scheduler', stop: () => scheduler.stop() }] : []),
    // Write out buffered view counts and queued side effects before the pool closes.
    { name: 'queue', stop: whenIdle },
    { name: 'db', stop: () => db.destroy() },
  ];
  const shutdown = gracefulShutdown(parts, { log: logger });
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', err => {
  logger.fatal({ err }, 'unhandled promise rejection');
  process.exit(1);
});

main().catch(err => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
