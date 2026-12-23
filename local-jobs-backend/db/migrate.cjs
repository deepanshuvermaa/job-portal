#!/usr/bin/env node
/**
 * `npm run db:migrate`: dbmate against MIGRATION_DATABASE_URL (the owner role), as Railway's pre-deploy step runs it.
 *
 * Pre-deploy runs while the previous deployment is still serving. A migration that needs a lock on a busy table
 * would otherwise queue, and every request touching that table queues behind it. So unless the URL already sets
 * one, `lock_timeout=5s` is added: the migration fails fast, the deploy stops, and the old version keeps serving
 * (WAVE4-L2-review R2; DEPLOY.md). Plain Node, no dependencies, so it runs in the slim image and before a build.
 */
'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const LOCK_TIMEOUT = '5s';

/** The URL with lock_timeout added if absent. Never echoes the URL: it holds the owner password. */
function withLockTimeout(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    url = null;
  }
  if (!url || !/^postgres(ql)?:$/.test(url.protocol)) throw new Error('MIGRATION_DATABASE_URL must be a postgres:// URL');
  const options = url.searchParams.get('options') || '';
  if (!url.searchParams.has('lock_timeout') && !/lock_timeout\s*=/.test(options)) url.searchParams.set('lock_timeout', LOCK_TIMEOUT);
  return url.toString();
}

function main() {
  const raw = process.env.MIGRATION_DATABASE_URL;
  if (!raw) {
    console.error('MIGRATION_DATABASE_URL is not set (the owner-role URL; see DEPLOY.md, "Variables").');
    return 2;
  }
  let target;
  try {
    target = withLockTimeout(raw);
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  const root = path.resolve(__dirname, '..');
  // dbmate's own CLI script run with this Node, not the .bin shim: Node refuses to spawn a Windows .cmd without a shell.
  const dbmate = path.join(root, 'node_modules', 'dbmate', 'dist', 'cli.js');
  const args = ['--env', 'DBMATE_TARGET_URL', '--migrations-dir', path.join(root, 'db', 'migrations'), '--no-dump-schema'];
  const command = process.argv.slice(2);
  // Passed through the environment, not argv, so the owner URL never shows up in a process list.
  const run = spawnSync(process.execPath, [dbmate, ...args, ...(command.length ? command : ['up'])], {
    stdio: 'inherit',
    env: { ...process.env, DBMATE_TARGET_URL: target },
  });
  if (run.error) {
    console.error(`could not start dbmate: ${run.error.message}`);
    return 1;
  }
  return run.status ?? 1;
}

module.exports = { withLockTimeout };

if (require.main === module) process.exit(main());
