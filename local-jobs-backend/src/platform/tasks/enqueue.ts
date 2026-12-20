import type { Executor } from '../db/db';
import type { TaskKind, TaskPayloads } from './types';

export interface EnqueueOptions {
  /** Enqueue at most once per (kind, dedupeKey), e.g. the document id for an OCR run. */
  dedupeKey?: string;
  /** Not before this moment; now by default. */
  runAfter?: Date;
}

/**
 * Records a background task. Pass the transaction of the change that needs it, so both commit or neither does; the
 * worker runs it later (src/jobs/run-background-tasks.job.ts).
 */
export async function enqueueTask<K extends TaskKind>(executor: Executor, kind: K, payload: TaskPayloads[K], options: EnqueueOptions = {}): Promise<void> {
  await executor
    .insertInto('background_tasks')
    .values({ kind, payload, dedupe_key: options.dedupeKey ?? null, run_after: options.runAfter ?? new Date() })
    .onConflict(oc => oc.columns(['kind', 'dedupe_key']).where('dedupe_key', 'is not', null).doNothing())
    .execute();
}
