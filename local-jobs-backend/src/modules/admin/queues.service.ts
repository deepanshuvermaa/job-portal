/**
 * The four review queues: employer verification, worker ID check, flagged jobs and reports.
 * Each lists oldest-first with its SLA age and supports bulk approve/reject with a reason.
 */
import { inTransaction } from '../../platform/db/db';
import type { Pagination } from '../../platform/http/pagination';
import { enqueueNotification } from '../../platform/notify/enqueue';
import { approveJobIn, takeDownJobIn, tellReporter } from './moderation.service';
import * as repo from './queues.repository';
import { audit } from './repository';
import { slaOf } from './sla';
import { QUEUES, type BulkDecisionInput, type QueueName } from './schemas';
import type { AdminContext } from './service';

const LISTERS = {
  employer_verification: repo.employerQueue,
  worker_id_check: repo.workerQueue,
  flagged_jobs: repo.jobQueue,
  reports: repo.reportQueue,
} satisfies Record<QueueName, (page: Pagination) => Promise<{ queued_at: Date | null }[]>>;

export async function summary(now: Date = new Date()) {
  const counts = await repo.summary();
  return Object.fromEntries(
    QUEUES.map(queue => {
      const { total, oldest } = counts[queue];
      return [queue, { total, ...(oldest ? slaOf(oldest, now) : { age_hours: 0, sla: 'ok' as const }) }];
    }),
  );
}

export async function list(queue: QueueName, page: Pagination, now: Date = new Date()) {
  const [rows, counts] = await Promise.all([LISTERS[queue](page), repo.summary()]);
  const items = rows.map(row => ({ ...row, ...slaOf(row.queued_at ?? now, now) }));
  return { rows: items, page: { page: page.page, limit: page.limit, total: counts[queue].total } };
}

/** `blocked` lists approvals refused because the employer is banned, removed or rejected. */
interface Decided {
  done: string[];
  blocked?: string[];
}
type Decider = (ctx: AdminContext, input: BulkDecisionInput, trx: Parameters<Parameters<typeof inTransaction>[0]>[0]) => Promise<Decided>;

function profileDecider(table: 'employer_profiles' | 'worker_profiles', kind: 'employer' | 'worker'): Decider {
  return async (ctx, input, trx) => {
    const approve = input.decision === 'approve';
    const code = approve ? null : (input.reason_code ?? null);
    const note = approve ? null : (input.reason ?? null);
    const done = await repo.decideProfiles(table, input.ids, { status: approve ? 'approved' : 'rejected', code, note, adminId: ctx.adminId }, trx);
    for (const userId of done) {
      await audit(
        { ...ctx, action: `verify_${kind}`, targetType: 'user', targetId: userId, details: { from: 'pending', to: approve ? 'approved' : 'rejected', bulk: true, reason_code: code, reason: note } },
        trx,
      );
      await enqueueNotification(trx, approve ? { userId, template: 'account_verified', params: {} } : { userId, template: 'account_rejected', params: { reason: note, reasonCode: code } });
    }
    return { done };
  };
}

const jobDecider: Decider = async (ctx, input, trx) => {
  const approve = input.decision === 'approve';
  const done: string[] = [];
  const blocked: string[] = [];
  for (const id of input.ids) {
    if (approve) {
      const result = await approveJobIn(trx, ctx, id, { bulk: true });
      if (result.kind === 'done') done.push(id);
      if (result.kind === 'blocked') blocked.push(id);
    } else if (await takeDownJobIn(trx, ctx, id, { code: input.reason_code ?? 'policy_violation', note: input.reason ?? null, bulk: true })) {
      done.push(id);
    }
  }
  return { done, blocked };
};

/** For reports, "approve" means the report was right and is resolved; "reject" dismisses it. */
const reportDecider: Decider = async (ctx, input, trx) => {
  const resolve = input.decision === 'approve';
  const decided = await repo.decideReports(input.ids, { resolve, notes: input.reason ?? null, adminId: ctx.adminId }, trx);
  for (const report of decided) {
    await audit({ ...ctx, action: 'update_report', targetType: 'report', targetId: report.id, details: { from: report.from, to: resolve ? 'resolved' : 'dismissed', action: 'none', bulk: true } }, trx);
    await tellReporter(trx, { id: report.id, reporter_id: report.reporter_id }, 'reviewed');
  }
  return { done: decided.map(r => r.id) };
};

const DECIDERS: Record<QueueName, Decider> = {
  employer_verification: profileDecider('employer_profiles', 'employer'),
  worker_id_check: profileDecider('worker_profiles', 'worker'),
  flagged_jobs: jobDecider,
  reports: reportDecider,
};

/** Items already decided by someone else come back in `skipped`, so two admins never overwrite each other. */
export async function bulkDecide(ctx: AdminContext, queue: QueueName, input: BulkDecisionInput) {
  const { done, blocked = [] } = await inTransaction(trx => DECIDERS[queue](ctx, input, trx));
  return { decided: done, skipped: input.ids.filter(id => !done.includes(id) && !blocked.includes(id)), blocked };
}
