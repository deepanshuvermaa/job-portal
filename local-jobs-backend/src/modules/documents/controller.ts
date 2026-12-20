import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { ok } from '../../platform/http/respond';
import type { SignedUrlQuery } from './schemas';
import * as service from './service';

export async function signedUrl(req: Request<object, unknown, unknown, SignedUrlQuery>, res: Response): Promise<void> {
  ok(res, await service.signedUrl(currentUser(req), req.query.user_id, req.query.kind));
}
