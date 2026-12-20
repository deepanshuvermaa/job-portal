import { describe, expect, it, vi } from 'vitest';
import { db, useSeededDatabase } from '../../test/helpers/db-test';
import { IDS } from '../../test/helpers/fixtures';
import { countJobView, flushJobViews, JOB_VIEWS_MAX_BUFFERED, pendingJobViews } from './job-views';
import { whenIdle } from './queue';

useSeededDatabase();

const views = (jobId: string) => db.selectFrom('jobs').select('views_count').where('id', '=', jobId).executeTakeFirstOrThrow().then(r => r.views_count);

describe('job views are counted in batches (#16)', () => {
  it('buffers views and writes them in one flush', async () => {
    const before = { j1: await views(IDS.J1), j3: await views(IDS.J3) };
    countJobView({ jobId: IDS.J1 });
    countJobView({ jobId: IDS.J1, workerId: IDS.W1, ip: '10.0.0.1', userAgent: 'test' });
    countJobView({ jobId: IDS.J3, workerId: IDS.W2 });
    expect(await views(IDS.J1)).toBe(before.j1);

    const execute = vi.spyOn(db.getExecutor(), 'executeQuery');
    await flushJobViews();
    // One UPDATE for every job's count, one INSERT for every worker's view row.
    expect(execute).toHaveBeenCalledTimes(2);
    execute.mockRestore();
    expect(await views(IDS.J1)).toBe((before.j1 ?? 0) + 2);
    expect(await views(IDS.J3)).toBe((before.j3 ?? 0) + 1);
    const rows = await db.selectFrom('job_views').select(['job_id', 'worker_id']).orderBy('job_id').execute();
    expect(rows).toEqual([
      { job_id: IDS.J1, worker_id: IDS.W1 },
      { job_id: IDS.J3, worker_id: IDS.W2 },
    ]);
  });

  it('is written out by whenIdle, so shutdown and tests see it', async () => {
    const before = await views(IDS.J1);
    countJobView({ jobId: IDS.J1 });
    await whenIdle();
    expect(await views(IDS.J1)).toBe((before ?? 0) + 1);
  });

  it('holds a bounded number of views and drops the rest', async () => {
    for (let i = 0; i < JOB_VIEWS_MAX_BUFFERED + 50; i++) countJobView({ jobId: `job-${i}`, workerId: IDS.W1 });
    expect(pendingJobViews()).toEqual({ jobs: JOB_VIEWS_MAX_BUFFERED, rows: JOB_VIEWS_MAX_BUFFERED });
    await flushJobViews();
    expect(pendingJobViews()).toEqual({ jobs: 0, rows: 0 });
  });
});
