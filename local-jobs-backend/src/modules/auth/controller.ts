import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { created, ok } from '../../platform/http/respond';
import type { PasswordLoginBody, RefreshBody, RegisterEmployerBody, RegisterWorkerBody, SetPasswordBody, VerifyBody } from './schemas';
import * as service from './service';

export async function verify(req: Request<object, unknown, VerifyBody>, res: Response): Promise<void> {
  ok(res, await service.verify(req.body));
}

function sendRegistration(res: Response, registration: service.Registration): void {
  if (registration.created) created(res, registration.result);
  else ok(res, registration.result);
}

export async function registerWorker(req: Request<object, unknown, RegisterWorkerBody>, res: Response): Promise<void> {
  sendRegistration(res, await service.registerWorker(req.body));
}

export async function registerEmployer(req: Request<object, unknown, RegisterEmployerBody>, res: Response): Promise<void> {
  sendRegistration(res, await service.registerEmployer(req.body));
}

export async function refresh(req: Request<object, unknown, RefreshBody>, res: Response): Promise<void> {
  ok(res, await service.refresh(req.body.refreshToken));
}

/** 204: there is nothing to return, and the client logs out locally whatever the answer. */
export async function logout(req: Request, res: Response): Promise<void> {
  await service.logout(currentUser(req).userId);
  res.status(204).end();
}

export async function passwordLogin(req: Request<object, unknown, PasswordLoginBody>, res: Response): Promise<void> {
  ok(res, await service.passwordLogin(req.body));
}

/** Answers with fresh tokens: every other session has just ended, this one carries on. */
export async function setPassword(req: Request<object, unknown, SetPasswordBody>, res: Response): Promise<void> {
  const { userId, via } = currentUser(req);
  ok(res, { tokens: await service.setOwnPassword(userId, req.body, via) });
}

export async function me(req: Request, res: Response): Promise<void> {
  const { userId, via } = currentUser(req);
  ok(res, await service.me(userId, via));
}
