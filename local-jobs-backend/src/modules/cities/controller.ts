import type { Request, Response } from 'express';
import { LIMITS } from '../../domain/constants';
import { ok } from '../../platform/http/respond';
import * as repo from './repository';
import type { CitiesQuery } from './schemas';

export async function list(req: Request<object, unknown, unknown, CitiesQuery>, res: Response): Promise<void> {
  ok(res, await repo.search(req.query.q, LIMITS.CITY_SEARCH_RESULTS));
}
