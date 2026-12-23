import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { AppError } from '../../platform/http/app-error';
import type { Pagination } from '../../platform/http/pagination';
import { created, ok, paginated } from '../../platform/http/respond';
import * as assisted from './assisted.service';
import * as team from './team.service';
import * as testimonials from './testimonials.service';
import * as insight from './insight.service';
import * as moderation from './moderation.service';
import * as queues from './queues.service';
import type {
  AddTeamMemberInput,
  AssistedJobInput,
  AuditQuery,
  BanUserInput,
  BulkDecisionInput,
  CreateTestimonialInput,
  DeleteUserInput,
  EditTestimonialInput,
  ListJobsQuery,
  ListReportsQuery,
  ListReviewsQuery,
  QueueName,
  RejectJobInput,
  SearchUsersQuery,
  UpdateReportInput,
  VerifyProfileInput,
} from './schemas';
import * as service from './service';

type Params<K extends string> = Record<K, string>;

const context = (req: Request<object, unknown, unknown, unknown>): service.AdminContext => ({
  adminId: currentUser(req).userId,
  ip: req.ip,
  userAgent: req.get('user-agent'),
});

export async function verifyWorker(req: Request<Params<'userId'>, unknown, VerifyProfileInput>, res: Response): Promise<void> {
  ok(res, await service.verifyProfile(context(req), 'worker', req.params.userId, req.body));
}

export async function verifyEmployer(req: Request<Params<'userId'>, unknown, VerifyProfileInput>, res: Response): Promise<void> {
  ok(res, await service.verifyProfile(context(req), 'employer', req.params.userId, req.body));
}

/** 201 with the job and whether an employer account was opened for it. */
export async function postJobForEmployer(req: Request<object, unknown, AssistedJobInput>, res: Response): Promise<void> {
  created(res, await assisted.postJobForEmployer(context(req), req.body));
}

export async function listTeam(_req: Request, res: Response): Promise<void> {
  ok(res, await team.listTeam());
}

export async function addTeamMember(req: Request<object, unknown, AddTeamMemberInput>, res: Response): Promise<void> {
  created(res, await team.addTeamMember(context(req), req.body));
}

export async function changeTeamRole(req: Request<Params<'userId'>, unknown, { role: AddTeamMemberInput['role'] }>, res: Response): Promise<void> {
  ok(res, await team.changeTeamRole(context(req), req.params.userId, req.body.role));
}

export async function removeTeamMember(req: Request<Params<'userId'>>, res: Response): Promise<void> {
  ok(res, await team.removeTeamMember(context(req), req.params.userId));
}

export async function listTestimonials(_req: Request, res: Response): Promise<void> {
  ok(res, await testimonials.listTestimonials());
}

export async function createTestimonial(req: Request<object, unknown, CreateTestimonialInput>, res: Response): Promise<void> {
  created(res, await testimonials.createTestimonial(context(req), req.body));
}

export async function editTestimonial(req: Request<Params<'testimonialId'>, unknown, EditTestimonialInput>, res: Response): Promise<void> {
  ok(res, await testimonials.editTestimonial(context(req), req.params.testimonialId, req.body));
}

export async function deleteTestimonial(req: Request<Params<'testimonialId'>>, res: Response): Promise<void> {
  ok(res, await testimonials.deleteTestimonial(context(req), req.params.testimonialId));
}

export async function setTestimonialPhoto(req: Request<Params<'testimonialId'>>, res: Response): Promise<void> {
  if (!req.file) throw AppError.validation('Please choose a photo to upload');
  ok(res, await testimonials.setTestimonialPhoto(context(req), req.params.testimonialId, req.file.buffer));
}

export async function me(req: Request, res: Response): Promise<void> {
  ok(res, await service.adminProfile(currentUser(req).userId));
}

export async function dashboard(_req: Request, res: Response): Promise<void> {
  ok(res, await service.dashboard());
}

export async function ban(req: Request<Params<'userId'>, unknown, BanUserInput>, res: Response): Promise<void> {
  ok(res, await service.setBanned(context(req), req.params.userId, true, req.body));
}

export async function unban(req: Request<Params<'userId'>, unknown, BanUserInput>, res: Response): Promise<void> {
  ok(res, await service.setBanned(context(req), req.params.userId, false, req.body));
}

export async function deleteUser(req: Request<Params<'userId'>, unknown, DeleteUserInput>, res: Response): Promise<void> {
  ok(res, await service.deleteUser(context(req), req.params.userId, req.body));
}

export async function queueSummary(_req: Request, res: Response): Promise<void> {
  ok(res, await queues.summary());
}

export async function queueList(req: Request<Params<'queue'>, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { rows, page } = await queues.list(req.params.queue as QueueName, req.query);
  paginated(res, rows, page);
}

export async function queueDecide(req: Request<Params<'queue'>, unknown, BulkDecisionInput>, res: Response): Promise<void> {
  ok(res, await queues.bulkDecide(context(req), req.params.queue as QueueName, req.body));
}

export async function allJobs(req: Request<object, unknown, unknown, ListJobsQuery>, res: Response): Promise<void> {
  const { rows, page } = await moderation.allJobs(req.query);
  paginated(res, rows, page);
}

export async function approveJob(req: Request<Params<'jobId'>>, res: Response): Promise<void> {
  ok(res, await moderation.approveJob(context(req), req.params.jobId));
}

export async function rejectJob(req: Request<Params<'jobId'>, unknown, RejectJobInput>, res: Response): Promise<void> {
  ok(res, await moderation.rejectJob(context(req), req.params.jobId, req.body));
}

export async function reports(req: Request<object, unknown, unknown, ListReportsQuery>, res: Response): Promise<void> {
  const { rows, page } = await moderation.reports(req.query);
  paginated(res, rows, page);
}

export async function updateReport(req: Request<Params<'reportId'>, unknown, UpdateReportInput>, res: Response): Promise<void> {
  ok(res, await moderation.updateReport(context(req), req.params.reportId, req.body));
}

export async function reviews(req: Request<object, unknown, unknown, ListReviewsQuery>, res: Response): Promise<void> {
  const { rows, page } = await moderation.reviews(req.query);
  paginated(res, rows, page);
}

export async function hideReview(req: Request<Params<'reviewId'>, unknown, { reason?: string | null }>, res: Response): Promise<void> {
  ok(res, await moderation.setReviewVisible(context(req), req.params.reviewId, false, req.body?.reason ?? null));
}

export async function showReview(req: Request<Params<'reviewId'>>, res: Response): Promise<void> {
  ok(res, await moderation.setReviewVisible(context(req), req.params.reviewId, true));
}

export async function searchUsers(req: Request<object, unknown, unknown, SearchUsersQuery>, res: Response): Promise<void> {
  const { rows, page } = await insight.searchUsers(req.query);
  paginated(res, rows, page);
}

export async function user360(req: Request<Params<'userId'>>, res: Response): Promise<void> {
  ok(res, await insight.user360(req.params.userId));
}

export async function auditLog(req: Request<object, unknown, unknown, AuditQuery>, res: Response): Promise<void> {
  const { rows, page } = await insight.auditLog(req.query);
  paginated(res, rows, page);
}
