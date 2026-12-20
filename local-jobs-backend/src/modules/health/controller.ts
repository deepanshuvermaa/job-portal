import type { Request, Response } from 'express';
import { pingDb } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { ok } from '../../platform/http/respond';
import { logger } from '../../platform/logger';

export async function health(_req: Request, res: Response): Promise<void> {
  ok(res, { status: 'OK', timestamp: new Date().toISOString() });
}

export async function ready(_req: Request, res: Response): Promise<void> {
  try {
    await pingDb();
  } catch (err) {
    logger.warn({ err }, 'readiness check failed');
    throw AppError.unavailable('Database unavailable');
  }
  ok(res, { status: 'ready' });
}
