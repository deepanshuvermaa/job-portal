import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { created, ok } from '../../platform/http/respond';
import type { InterviewParams, InterviewStatusInput, RespondInput, ScheduleInterviewInput } from './schemas';
import * as service from './service';

export async function schedule(req: Request<object, unknown, ScheduleInterviewInput>, res: Response): Promise<void> {
  created(res, await service.schedule(currentUser(req).userId, req.body));
}

export async function mine(req: Request, res: Response): Promise<void> {
  ok(res, await service.myInterviews(currentUser(req)));
}

export async function updateStatus(req: Request<InterviewParams, unknown, InterviewStatusInput>, res: Response): Promise<void> {
  await service.updateStatus(currentUser(req).userId, req.params.id, req.body);
  ok(res, { message: `Interview marked as ${req.body.status}` });
}

export async function detail(req: Request<InterviewParams>, res: Response): Promise<void> {
  ok(res, await service.interviewDetail(currentUser(req), req.params.id));
}

export async function noShow(req: Request<InterviewParams>, res: Response): Promise<void> {
  ok(res, await service.reportNoShow(currentUser(req).userId, req.params.id));
}

export async function respond(req: Request<InterviewParams, unknown, RespondInput>, res: Response): Promise<void> {
  await service.respond(currentUser(req).userId, req.params.id, req.body);
  ok(res, { message: 'Response recorded' });
}
