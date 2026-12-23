import { z } from 'zod';
import { JOB_STATUSES, LIMITS, REPORT_STATUSES } from '../../domain/constants';
import { REJECTION_REASONS } from '../../domain/rejection-reasons';
import { adminPaginationQuery } from '../../platform/http/pagination';
import { blankToNull, idParam, mobileNumber, optionalText, requiredText } from '../../platform/http/validate';
import { newPassword } from '../auth/schemas';
import { employerProfileShape } from '../employers/schemas';
import { createJobBody } from '../jobs/schemas';
import { ADMIN_ROLES } from './permissions';

export const userParams = z.object({ userId: idParam });
export const jobParams = z.object({ jobId: idParam });
export const reportParams = z.object({ reportId: idParam });
export const reviewParams = z.object({ reviewId: idParam });

const reasonCode = z.enum(REJECTION_REASONS);

/** Approve or reject only: sending a profile back to `pending` is the user's own re-submit, not an admin decision. */
export const verifyProfileBody = z
  .object({
    status: z.enum(['approved', 'rejected']),
    reason_code: reasonCode.optional(),
    rejection_reason: optionalText(500),
  })
  .refine(b => b.status === 'approved' || Boolean(b.reason_code || b.rejection_reason), { message: 'Give a reason for rejecting', path: ['rejection_reason'] });
export type VerifyProfileInput = z.infer<typeof verifyProfileBody>;

/** Deleting needs the target id repeated in the body; 2FA re-auth comes in a later wave. */
export const deleteUserBody = z.object({ confirm: idParam, reason: optionalText(500) });
export type DeleteUserInput = z.infer<typeof deleteUserBody>;

export const banUserBody = z.object({ reason: optionalText(500) });
export type BanUserInput = z.infer<typeof banUserBody>;

export const QUEUES = ['employer_verification', 'worker_id_check', 'flagged_jobs', 'reports'] as const;
export type QueueName = (typeof QUEUES)[number];
export const paginationOnly = adminPaginationQuery;
export const queueParams = z.object({ queue: z.enum(QUEUES) });

/** A rejection always carries a reason, so the person affected can be told what to fix. */
export const bulkDecisionBody = z
  .object({
    decision: z.enum(['approve', 'reject']),
    ids: z.array(idParam).min(1).max(LIMITS.PAGE_SIZE_MAX),
    reason: optionalText(500),
    reason_code: reasonCode.optional(),
  })
  .refine(b => b.decision === 'approve' || Boolean(b.reason_code || b.reason), { message: 'Give a reason for rejecting', path: ['reason'] });
export type BulkDecisionInput = z.infer<typeof bulkDecisionBody>;

const blankToUndefined = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/** Under two characters matches half the table, so it is refused instead of answered with everything. */
export const searchUsersQuery = adminPaginationQuery.extend({
  q: z.preprocess(blankToUndefined, z.string().trim().min(2, 'Type at least 2 characters to search').max(LIMITS.SEARCH_TERM_MAX).optional()),
  include_deleted: z.enum(['true', 'false']).optional().transform(v => v === 'true'),
  /** Without it, every kind of account; the console opens on this list, newest first. */
  role: z.enum(['worker', 'employer', 'admin']).optional(),
});
export type SearchUsersQuery = z.infer<typeof searchUsersQuery>;

export const auditQuery = adminPaginationQuery.extend({
  action: z.string().trim().min(1).max(100).optional(),
  target_type: z.string().trim().min(1).max(30).optional(),
  target_id: idParam.optional(),
  admin_id: idParam.optional(),
});
export type AuditQuery = z.infer<typeof auditQuery>;

export const REPORT_ACTIONS = ['none', 'take_down_job'] as const;

/** `take_down_job` rejects the reported job in the same transaction; it only makes sense for a resolved report. */
export const updateReportBody = z
  .object({
    status: z.enum(REPORT_STATUSES),
    admin_notes: optionalText(2000),
    action: z.enum(REPORT_ACTIONS).default('none'),
    reason_code: reasonCode.optional(),
  })
  .refine(b => b.action === 'none' || b.status === 'resolved', { message: 'Take a job down only when you resolve the report', path: ['action'] });
export type UpdateReportInput = z.infer<typeof updateReportBody>;

/** A job leaves the feed with a preset reason, so the employer is told what to fix. */
export const rejectJobBody = z.object({ reason_code: reasonCode, note: optionalText(500) });
export type RejectJobInput = z.infer<typeof rejectJobBody>;

export const listReviewsQuery = adminPaginationQuery.extend({ hidden: z.enum(['true', 'false']).optional().transform(v => (v === undefined ? undefined : v === 'true')) });
export type ListReviewsQuery = z.infer<typeof listReviewsQuery>;

export const listJobsQuery = adminPaginationQuery.extend({
  city: z.string().trim().min(1).max(100).optional(),
  status: z.enum(JOB_STATUSES).optional(),
  /** One job, for the link from a report. */
  id: idParam.optional(),
});
export type ListJobsQuery = z.infer<typeof listJobsQuery>;

export const listReportsQuery = adminPaginationQuery.extend({ status: z.enum(REPORT_STATUSES).optional() });
export type ListReportsQuery = z.infer<typeof listReportsQuery>;

/**
 * Assisted posting: an admin posts a job for an employer who will not fill the form. The employer is found by phone,
 * or an account is opened for them with these basics. `password` is an optional temporary one they sign in with and
 * must then replace. `consent` records that the employer agreed to be listed and contacted.
 */
export const assistedJobBody = z.object({
  employer: z.object({
    phone: mobileNumber,
    contact_person: requiredText(100),
    business_name: requiredText(150),
    email: blankToNull(z.string().trim().toLowerCase().max(255).email('Enter a valid email').nullable()).optional(),
    business_type: employerProfileShape.business_type,
    city: requiredText(100),
    state: optionalText(100),
    locality: optionalText(100),
    address: optionalText(300),
    password: newPassword.optional(),
  }),
  job: createJobBody,
  consent: z.literal(true, { errorMap: () => ({ message: 'Confirm that the employer agreed to this listing' }) }),
});
export type AssistedJobInput = z.infer<typeof assistedJobBody>;

/** A temporary password an admin gives a worker or employer, for example over a call. */
export const temporaryPasswordBody = z.object({ password: newPassword, reason: optionalText(500) });
export type TemporaryPasswordInput = z.infer<typeof temporaryPasswordBody>;

export const teamRoleBody = z.object({ role: z.enum(ADMIN_ROLES) });
export const addTeamMemberBody = teamRoleBody.extend({ phone: mobileNumber });
export type AddTeamMemberInput = z.infer<typeof addTeamMemberBody>;

export const testimonialParams = z.object({ testimonialId: z.string().uuid() });

/** A real person's words for the landing page. `author_role` is their work; `author_company` their business and/or city. */
const testimonialFields = z.object({
  author_name: z.string().trim().min(2, 'Write their name').max(80),
  author_role: optionalText(80),
  author_company: optionalText(120),
  quote: z.string().trim().min(10, 'Write at least 10 characters').max(400),
  quote_hindi: optionalText(400),
  is_active: z.boolean(),
  display_order: z.number().int().min(0).max(9999),
});

/** Publishing someone's name and words needs their agreement; it is recorded in the audit entry, not a column. */
export const createTestimonialBody = testimonialFields.extend({
  is_active: testimonialFields.shape.is_active.default(true),
  display_order: testimonialFields.shape.display_order.default(0),
  consent: z.literal(true, { errorMap: () => ({ message: 'Confirm that this person agreed to be shown on the website' }) }),
});
export type CreateTestimonialInput = z.infer<typeof createTestimonialBody>;

/** Any subset of the fields: hiding one sends only `is_active`. */
export const editTestimonialBody = testimonialFields.partial().refine(b => Object.keys(b).length > 0, { message: 'Nothing to change' });
export type EditTestimonialInput = z.infer<typeof editTestimonialBody>;
