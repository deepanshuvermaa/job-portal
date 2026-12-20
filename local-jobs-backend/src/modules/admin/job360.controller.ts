import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { ok } from '../../platform/http/respond';
import * as service from './job360.service';
import type { EditJobInput, ExcludeMatchInput, NoteInput, ReasonedInput } from './job360.schemas';
import type { AdminContext } from './service';

const context = (req: Request<any, any, any, any>): AdminContext => ({ adminId: currentUser(req).userId, ip: req.ip, userAgent: req.get('user-agent') });

type Job = { jobId: string };

export async function job360(req: Request<Job>, res: Response): Promise<void> {
  ok(res, await service.job360(req.params.jobId));
}
export async function closeJob(req: Request<Job, unknown, ReasonedInput>, res: Response): Promise<void> {
  ok(res, await service.closeJob(context(req), req.params.jobId, req.body));
}
export async function fillJob(req: Request<Job, unknown, NoteInput>, res: Response): Promise<void> {
  ok(res, await service.fillJob(context(req), req.params.jobId, req.body));
}
export async function reopenJob(req: Request<Job, unknown, NoteInput>, res: Response): Promise<void> {
  ok(res, await service.reopenJob(context(req), req.params.jobId, req.body));
}
export async function restoreJob(req: Request<Job, unknown, NoteInput>, res: Response): Promise<void> {
  ok(res, await service.restoreJob(context(req), req.params.jobId, req.body));
}
export async function editJob(req: Request<Job, unknown, EditJobInput>, res: Response): Promise<void> {
  ok(res, await service.editJob(context(req), req.params.jobId, req.body));
}
export async function closeApplication(req: Request<{ applicationId: string }, unknown, ReasonedInput>, res: Response): Promise<void> {
  ok(res, await service.closeApplication(context(req), req.params.applicationId, req.body));
}
export async function reopenApplication(req: Request<{ applicationId: string }, unknown, NoteInput>, res: Response): Promise<void> {
  ok(res, await service.reopenApplication(context(req), req.params.applicationId, req.body));
}
export async function cancelInterview(req: Request<{ interviewId: string }, unknown, ReasonedInput>, res: Response): Promise<void> {
  ok(res, await service.cancelInterview(context(req), req.params.interviewId, req.body));
}
export async function revokeInvite(req: Request<{ inviteId: string }, unknown, ReasonedInput>, res: Response): Promise<void> {
  ok(res, await service.revokeInvite(context(req), req.params.inviteId, req.body));
}
export async function excludeMatch(req: Request<Job, unknown, ExcludeMatchInput>, res: Response): Promise<void> {
  ok(res, await service.excludeMatch(context(req), req.params.jobId, req.body));
}
export async function includeMatch(req: Request<Job & { workerId: string }>, res: Response): Promise<void> {
  ok(res, await service.includeMatch(context(req), req.params.jobId, req.params.workerId));
}
