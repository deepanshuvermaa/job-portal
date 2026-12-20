/**
 * The single database client: one pg Pool wrapped by Kysely (CONTRACTS §6 A14).
 * Repositories are the only callers.
 */
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { config } from '../config';
import { AppError } from '../http/app-error';
import type { ErrorCode } from '../../domain/constants';
import type { DB } from './database.types';

// Keep API shapes stable: numerics and counts as JS numbers, DATE as 'YYYY-MM-DD' (no timezone shift).
pg.types.setTypeParser(pg.types.builtins.NUMERIC, value => Number(value));
pg.types.setTypeParser(pg.types.builtins.INT8, value => Number(value));
pg.types.setTypeParser(pg.types.builtins.DATE, value => value);

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  // Railway's public proxy presents a certificate that does not chain to a public root.
  ssl: config.DATABASE_SSL ? { rejectUnauthorized: false } : false,
  max: config.DATABASE_POOL_MAX,
  statement_timeout: 10_000,
  // Fail a request that cannot get a connection instead of queueing it for ever, and never let a stuck client hold one open.
  connectionTimeoutMillis: 5_000,
  options: '-c idle_in_transaction_session_timeout=15000',
});

export const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });

/** The database or an open transaction; repositories accept either. */
export type Executor = Kysely<DB>;

/** Runs `work` in one transaction. Services use this for multi-step writes. */
export function inTransaction<T>(work: (trx: Executor) => Promise<T>): Promise<T> {
  return db.transaction().execute(work);
}

export async function pingDb(): Promise<void> {
  await sql`select 1`.execute(db);
}

/** RAISE codes from the SQL functions (CONTRACTS §1, §6 A12) and their HTTP mapping. */
const RAISED: Record<string, { code: ErrorCode; status: number; message: string }> = {
  INSUFFICIENT_CREDITS: { code: 'INSUFFICIENT_CREDITS', status: 402, message: 'Not enough credits. Please buy more.' },
  ALREADY_APPLIED: { code: 'ALREADY_APPLIED', status: 409, message: 'You have already applied to this job' },
  DAILY_LIMIT_REACHED: { code: 'DAILY_LIMIT_REACHED', status: 429, message: 'Daily application limit reached' },
  JOB_NOT_OPEN: { code: 'JOB_NOT_OPEN', status: 409, message: 'This job is not accepting applications' },
  WORKER_EXCLUDED: { code: 'WORKER_EXCLUDED', status: 409, message: "This worker can't be invited to this job." },
  JOB_FILLED: { code: 'JOB_FILLED', status: 409, message: 'This job has been filled' },
  PAYMENT_INVALID: { code: 'PAYMENT_INVALID', status: 400, message: 'Payment could not be verified' },
  RATE_LIMITED: { code: 'RATE_LIMITED', status: 429, message: 'Daily limit reached. Please try again tomorrow.' },
  PLAN_LIMIT: { code: 'PLAN_LIMIT', status: 403, message: 'Your plan allows no more active jobs. Upgrade to post more.' },
  NOT_HIREABLE: { code: 'NOT_HIREABLE', status: 409, message: 'This application can no longer be hired' },
  INTERVIEW_CLOSED: { code: 'INTERVIEW_CLOSED', status: 409, message: 'This interview is already closed' },
  NO_SHOW_WINDOW: { code: 'NO_SHOW_WINDOW', status: 409, message: 'A no-show can be reported from the interview time until 48 hours after it' },
  NO_SHOW_LIMIT: { code: 'NO_SHOW_LIMIT', status: 429, message: 'No-show refunds are limited to 2 a month' },
  VERIFICATION_REQUIRED: {
    code: 'VERIFICATION_REQUIRED',
    status: 403,
    message: 'Get your business verified to see numbers of workers who have not applied to your jobs',
  },
  CONTACT_REVOKED: { code: 'CONTACT_REVOKED', status: 403, message: 'This contact is no longer available to you. Contact support if you think this is a mistake.' },
  NOT_FOUND: { code: 'NOT_FOUND', status: 404, message: 'Not found' },
  VALIDATION_ERROR: { code: 'VALIDATION_ERROR', status: 400, message: 'Please check the details and try again' },
};

/** Maps a PostgreSQL error to an AppError, or returns null when it is not a known case. */
export function mapDbError(err: unknown): AppError | null {
  if (!(err instanceof pg.DatabaseError)) return null;
  if (err.code === 'P0001') {
    const raised = RAISED[err.message];
    return raised ? new AppError(raised.code, raised.status, raised.message) : null;
  }
  // A lost lock race or serialisation failure rolled the whole transaction back, so retrying is safe.
  if (err.code === '40P01' || err.code === '40001') return new AppError('TRY_AGAIN', 503, 'We are busy right now. Please try again in a moment.');
  if (err.code === '23505') return AppError.conflict('This already exists');
  if (['23502', '23503', '23514', '22P02'].includes(err.code ?? '')) return AppError.validation();
  return null;
}

/** True when `err` is a RAISE from a SQL function with exactly this code. */
export function isRaised(err: unknown, code: string): boolean {
  return err instanceof pg.DatabaseError && err.code === 'P0001' && err.message === code;
}

type Qualified<A extends string, C extends readonly string[]> = { [K in keyof C]: `${A}.${C[K] & string}` };

/** Qualifies a column list with a table alias, for joins where names would be ambiguous. */
export function columnsOf<A extends string, const C extends readonly string[]>(alias: A, columns: C): Qualified<A, C> {
  return columns.map(column => `${alias}.${column}`) as unknown as Qualified<A, C>;
}
