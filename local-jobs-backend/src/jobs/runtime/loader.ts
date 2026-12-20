import { readdirSync } from 'node:fs';
import path from 'node:path';
import cron from 'node-cron';
import type { JobDefinition } from '../types';

/** Compiled output has `.job.js`; ts-node and vitest see `.job.ts`. Declarations and tests never match. */
const JOB_FILE = /^([a-z0-9-]+)\.job\.(?:js|ts)$/;

function assertDefinition(file: string, name: string, def: Partial<JobDefinition> | undefined): JobDefinition {
  if (!def || def.name !== name) throw new Error(`${file}: default export must be a JobDefinition named "${name}"`);
  if (typeof def.schedule !== 'string' || !cron.validate(def.schedule)) throw new Error(`${file}: invalid cron schedule`);
  if (typeof def.period !== 'function' || typeof def.run !== 'function') throw new Error(`${file}: period and run are required`);
  return def as JobDefinition;
}

/**
 * Loads every `*.job.(js|ts)` default export in `dir`. A broken job fails the whole load: a worker
 * that silently skips a job is worse than one that refuses to start.
 */
export async function loadJobs(dir: string): Promise<JobDefinition[]> {
  const files = readdirSync(dir).filter(f => JOB_FILE.test(f)).sort();
  const jobs: JobDefinition[] = [];
  for (const file of files) {
    const name = JOB_FILE.exec(file)?.[1] ?? file;
    const loaded = (await import(path.join(dir, file))) as { default?: Partial<JobDefinition> };
    jobs.push(assertDefinition(file, name, loaded.default));
  }
  return jobs;
}
