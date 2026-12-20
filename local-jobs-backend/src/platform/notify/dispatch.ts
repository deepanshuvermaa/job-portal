/**
 * Delivers due outbox rows. Per row: write the in-app notification, then try the user's channels
 * in order (WhatsApp, push, SMS) until one accepts; retry with backoff when none does.
 */
import type { Executor } from '../db/db';
import type { logger } from '../logger';
import {
  claimDue, deleteTokens, LEASE_SECONDS, loadRecipients, recordOutcome, releaseRows, writeInApp,
  type ClaimedRow, type Outcome, type RecipientContext,
} from './dispatch-repository';
import { quietUntil } from './quiet-hours';
import { definitionOf, render } from './templates';
import { NotifyError, type Channel, type Notifier, type RenderedMessage } from './types';

export const MAX_ATTEMPTS = 5;
/** Delay before attempt 2, 3, 4 and 5. */
export const BACKOFF_MINUTES = [1, 5, 30, 120] as const;
const CHANNEL_ORDER: Channel[] = ['whatsapp', 'push', 'sms', 'console'];

/** The longest one channel may take before the dispatcher gives up on it and tries the next. */
export const CHANNEL_TIMEOUT_MS = 10_000;
/** One row at its worst: every channel times out, plus the row's own queries. */
export const ROW_WORST_CASE_MS = CHANNEL_ORDER.length * CHANNEL_TIMEOUT_MS + 5_000;

export interface DispatchDeps {
  db: Executor;
  notifiers: Notifier[];
  now: Date;
  log: typeof logger;
  /** Restricts the run to these templates; tests use it to flush one kind without touching the rest. */
  only?: string[];
  /** The wall clock while the batch runs; by default `now` plus the real time elapsed. Tests replace it. */
  clock?: () => Date;
  /** Per-channel bound; CHANNEL_TIMEOUT_MS unless a test shortens it. */
  channelTimeoutMs?: number;
}

/** Settles with the send, or rejects once `ms` have passed, so a hung provider cannot hold a row past its bound. */
function withTimeout<T>(work: Promise<T>, ms: number, channel: Channel): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NotifyError(channel, 'provider timed out')), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

function wantedChannels(template: string, ctx: RecipientContext): Set<Channel> {
  const def = definitionOf(template);
  const wanted = new Set<Channel>();
  if (!def) return wanted;
  if (ctx.whatsapp && def.channels.whatsapp && def.whatsapp) wanted.add('whatsapp');
  if (ctx.push && def.channels.push) wanted.add('push');
  if (ctx.smsFallback && def.channels.smsFallback) wanted.add('sms');
  if (ctx.whatsapp || ctx.push || ctx.smsFallback) wanted.add('console');
  return wanted;
}

/** Notifiers to try, in channel order, for what the user allows and the template permits. */
function route(notifiers: Notifier[], template: string, ctx: RecipientContext): Notifier[] {
  const wanted = wantedChannels(template, ctx);
  return CHANNEL_ORDER.flatMap(channel =>
    notifiers.filter(n => n.channel === channel && wanted.has(channel) && (channel !== 'push' || ctx.pushTokens.length > 0)),
  );
}

export function failureOutcome(attemptsSoFar: number, error: string, now: Date): Outcome {
  const attempts = attemptsSoFar + 1;
  if (attempts >= MAX_ATTEMPTS) return { status: 'failed', error };
  const delay = BACKOFF_MINUTES[attempts - 1] ?? BACKOFF_MINUTES[BACKOFF_MINUTES.length - 1];
  return { status: 'retry', error, attempts, nextAttemptAt: new Date(now.getTime() + delay * 60_000) };
}

async function deliver(deps: DispatchDeps, row: ClaimedRow, ctx: RecipientContext, message: RenderedMessage, chain: Notifier[]): Promise<Outcome> {
  let lastError = 'delivery failed';
  for (const notifier of chain) {
    try {
      const result = await withTimeout(
        notifier.send({ userId: ctx.userId, phone: ctx.phone, language: ctx.language, pushTokens: ctx.pushTokens }, message),
        deps.channelTimeoutMs ?? CHANNEL_TIMEOUT_MS,
        notifier.channel,
      );
      await deleteTokens(deps.db, result.invalidTokens ?? []);
      return { status: 'sent' };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'delivery failed';
      if (err instanceof NotifyError) await deleteTokens(deps.db, err.invalidTokens);
      deps.log.warn({ outboxId: row.id, channel: notifier.channel, err: lastError }, 'notification channel failed');
    }
  }
  return failureOutcome(row.attempts, lastError, deps.now);
}

async function handleRow(deps: DispatchDeps, row: ClaimedRow, ctx: RecipientContext | undefined): Promise<Outcome> {
  if (!ctx) return { status: 'skipped', reason: 'recipient_unavailable' };
  let message: RenderedMessage;
  try {
    message = render(row.template, row.params, ctx.language, ctx.role);
  } catch (err) {
    return { status: 'failed', error: err instanceof Error ? err.message : 'render failed' };
  }
  if (!row.in_app_at) {
    const meta = row.template === 'generic_notice' ? ((row.params as { metadata?: object }).metadata ?? {}) : (row.params as object);
    const type = row.template === 'generic_notice' ? String((row.params as { type: string }).type) : row.template;
    await writeInApp(deps.db, row, {
      type, title: message.title, message: message.body, link: message.link,
      metadata: { ...meta, template: row.template, deep_link: message.link },
    });
  }
  const chain = route(deps.notifiers, row.template, ctx);
  if (chain.length === 0) return { status: 'skipped', reason: wantedChannels(row.template, ctx).size === 0 ? 'opted_out' : 'no_channel' };
  const quietEnd = definitionOf(row.template)?.ignoresQuietHours ? null : quietUntil(deps.now, ctx.quietStart, ctx.quietEnd);
  if (quietEnd) return { status: 'defer', nextAttemptAt: quietEnd };
  return deliver(deps, row, ctx, message, chain);
}

export interface DispatchSummary {
  claimed: number;
  sent: number;
}

/**
 * Leases one batch and delivers it. The lease is LEASE_SECONDS from `now`; a row is only started while a whole
 * ROW_WORST_CASE_MS still fits before the lease ends. The rest go back at once, so no row is ever being delivered
 * by this dispatcher while another one may claim it (#9).
 */
export async function dispatchDue(deps: DispatchDeps): Promise<DispatchSummary> {
  const startedAt = Date.now();
  const clock = deps.clock ?? (() => new Date(deps.now.getTime() + (Date.now() - startedAt)));
  const leaseEnd = deps.now.getTime() + LEASE_SECONDS * 1000;
  const rows = await claimDue(deps.db, deps.now, deps.only);
  const recipients = await loadRecipients(deps.db, [...new Set(rows.map(r => r.user_id))]);
  let sent = 0;
  for (const [index, row] of rows.entries()) {
    const at = clock();
    if (leaseEnd - at.getTime() < ROW_WORST_CASE_MS) {
      const rest = rows.slice(index).map(r => r.id);
      await releaseRows(deps.db, rest, at);
      deps.log.warn({ released: rest.length }, 'notification batch ran long; handed the rest back');
      break;
    }
    let outcome: Outcome;
    try {
      outcome = await handleRow(deps, row, recipients.get(row.user_id));
    } catch (err) {
      deps.log.error({ err, outboxId: row.id }, 'notification dispatch failed');
      outcome = failureOutcome(row.attempts, 'dispatch error', deps.now);
    }
    await recordOutcome(deps.db, row.id, outcome);
    if (outcome.status === 'sent') sent += 1;
  }
  return { claimed: rows.length, sent };
}
