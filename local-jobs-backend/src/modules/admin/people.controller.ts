import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { ok } from '../../platform/http/respond';
import * as people from './people.service';
import type { MediaKind, NoteInput, OptionalReasonInput, ReasonInput, RevokeUnlockInput } from './people.schemas';
import type { TemporaryPasswordInput } from './schemas';
import type { AdminContext } from './service';

const context = (req: Request<object, unknown, unknown, unknown>): AdminContext => ({
  adminId: currentUser(req).userId,
  ip: req.ip,
  userAgent: req.get('user-agent'),
});

type User = { userId: string };

export async function restore(req: Request<User, unknown, OptionalReasonInput>, res: Response): Promise<void> {
  ok(res, await people.restoreAccount(context(req), req.params.userId, req.body));
}

export async function resetVerification(req: Request<User, unknown, ReasonInput>, res: Response): Promise<void> {
  ok(res, await people.resetVerification(context(req), req.params.userId, req.body));
}

export async function removeMedia(req: Request<User & { kind: MediaKind }, unknown, ReasonInput>, res: Response): Promise<void> {
  ok(res, await people.removeMedia(context(req), req.params.userId, req.params.kind, req.body));
}

export async function suspendPosting(req: Request<User, unknown, ReasonInput>, res: Response): Promise<void> {
  ok(res, await people.setPostingSuspended(context(req), req.params.userId, true, req.body));
}

export async function restorePosting(req: Request<User, unknown, OptionalReasonInput>, res: Response): Promise<void> {
  ok(res, await people.setPostingSuspended(context(req), req.params.userId, false, req.body));
}

export async function revokeUnlock(req: Request<User & { unlockId: string }, unknown, RevokeUnlockInput>, res: Response): Promise<void> {
  ok(res, await people.revokeUnlock(context(req), req.params.userId, req.params.unlockId, req.body));
}

export async function reinstateUnlock(req: Request<User & { unlockId: string }, unknown, OptionalReasonInput>, res: Response): Promise<void> {
  ok(res, await people.reinstateUnlock(context(req), req.params.userId, req.params.unlockId, req.body));
}

export async function addNote(req: Request<User, unknown, NoteInput>, res: Response): Promise<void> {
  ok(res, await people.addNote(context(req), req.params.userId, req.body));
}

export async function setTemporaryPassword(req: Request<User, unknown, TemporaryPasswordInput>, res: Response): Promise<void> {
  ok(res, await people.setTemporaryPassword(context(req), req.params.userId, req.body));
}

export async function signOutEverywhere(req: Request<User, unknown, OptionalReasonInput>, res: Response): Promise<void> {
  ok(res, await people.signOutEverywhere(context(req), req.params.userId, req.body));
}
