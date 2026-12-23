import { Router } from 'express';
import { wrap } from '../../platform/http/respond';
import { upload } from '../../platform/http/upload';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import * as people from './people.controller';
import * as p from './people.schemas';
import * as job360 from './job360.controller';
import * as j360 from './job360.schemas';
import { adminSession, requireAdminPermission as allow, queueDecisionPermission, reportUpdatePermission, revokeUnlockPermission } from './permissions';
import * as s from './schemas';

export const adminRoutes = Router();
const user = validate({ params: s.userParams });
const job = validate({ params: s.jobParams });
const review = validate({ params: s.reviewParams });

adminRoutes.get('/api/admin/me', adminSession, wrap(controller.me));
adminRoutes.get('/api/admin/dashboard', allow('dashboard.view'), wrap(controller.dashboard));

adminRoutes.get('/api/admin/queues', allow('queues.view'), wrap(controller.queueSummary));
adminRoutes.get('/api/admin/queues/:queue', allow('queues.view'), validate({ params: s.queueParams, query: s.paginationOnly }), wrap(controller.queueList));
adminRoutes.post('/api/admin/queues/:queue/decisions', allow(queueDecisionPermission), validate({ params: s.queueParams, body: s.bulkDecisionBody }), wrap(controller.queueDecide));

adminRoutes.put('/api/admin/workers/:userId/verify', allow('verification.decide'), validate({ params: s.userParams, body: s.verifyProfileBody }), wrap(controller.verifyWorker));
adminRoutes.put('/api/admin/employers/:userId/verify', allow('verification.decide'), validate({ params: s.userParams, body: s.verifyProfileBody }), wrap(controller.verifyEmployer));

adminRoutes.get('/api/admin/users', allow('users.view'), validate({ query: s.searchUsersQuery }), wrap(controller.searchUsers));
adminRoutes.get('/api/admin/users/:userId/360', allow('users.view'), user, wrap(controller.user360));
adminRoutes.put('/api/admin/users/:userId/ban', allow('users.ban'), validate({ params: s.userParams, body: s.banUserBody }), wrap(controller.ban));
adminRoutes.put('/api/admin/users/:userId/unban', allow('users.ban'), validate({ params: s.userParams, body: s.banUserBody }), wrap(controller.unban));
adminRoutes.delete('/api/admin/users/:userId', allow('users.delete'), validate({ params: s.userParams, body: s.deleteUserBody }), wrap(controller.deleteUser));

adminRoutes.get('/api/admin/jobs/all', allow('jobs.moderate'), validate({ query: s.listJobsQuery }), wrap(controller.allJobs));
// Assisted posting: a job for an employer who will not fill the form, opening their account if they have none.
adminRoutes.post('/api/admin/jobs', allow('jobs.moderate'), validate({ body: s.assistedJobBody }), wrap(controller.postJobForEmployer));
adminRoutes.put('/api/admin/jobs/:jobId/approve', allow('jobs.moderate'), job, wrap(controller.approveJob));
adminRoutes.put('/api/admin/jobs/:jobId/reject', allow('jobs.moderate'), validate({ params: s.jobParams, body: s.rejectJobBody }), wrap(controller.rejectJob));

adminRoutes.get('/api/admin/reports', allow('reports.handle'), validate({ query: s.listReportsQuery }), wrap(controller.reports));
adminRoutes.put('/api/admin/reports/:reportId', allow(reportUpdatePermission), validate({ params: s.reportParams, body: s.updateReportBody }), wrap(controller.updateReport));

adminRoutes.get('/api/admin/reviews', allow('reviews.moderate'), validate({ query: s.listReviewsQuery }), wrap(controller.reviews));
adminRoutes.put('/api/admin/reviews/:reviewId/hide', allow('reviews.moderate'), validate({ params: s.reviewParams, body: p.optionalReasonBody }), wrap(controller.hideReview));
adminRoutes.put('/api/admin/reviews/:reviewId/show', allow('reviews.moderate'), review, wrap(controller.showReview));

// The admin team: owner only.
adminRoutes.get('/api/admin/team', allow('admins.manage'), wrap(controller.listTeam));
adminRoutes.post('/api/admin/team', allow('admins.manage'), validate({ body: s.addTeamMemberBody }), wrap(controller.addTeamMember));
adminRoutes.put('/api/admin/team/:userId', allow('admins.manage'), validate({ params: s.userParams, body: s.teamRoleBody }), wrap(controller.changeTeamRole));
adminRoutes.delete('/api/admin/team/:userId', allow('admins.manage'), user, wrap(controller.removeTeamMember));

// Testimonials on the landing page: owner only, since they speak for the company.
const testimonial = validate({ params: s.testimonialParams });
adminRoutes.get('/api/admin/testimonials', allow('content.manage'), wrap(controller.listTestimonials));
adminRoutes.post('/api/admin/testimonials', allow('content.manage'), validate({ body: s.createTestimonialBody }), wrap(controller.createTestimonial));
adminRoutes.put('/api/admin/testimonials/:testimonialId', allow('content.manage'), validate({ params: s.testimonialParams, body: s.editTestimonialBody }), wrap(controller.editTestimonial));
adminRoutes.delete('/api/admin/testimonials/:testimonialId', allow('content.manage'), testimonial, wrap(controller.deleteTestimonial));
adminRoutes.post('/api/admin/testimonials/:testimonialId/photo', allow('content.manage'), testimonial, upload.single('photo'), wrap(controller.setTestimonialPhoto));

adminRoutes.get('/api/admin/audit-logs', allow('audit.view'), validate({ query: s.auditQuery }), wrap(controller.auditLog));

// ---- Job 360 (CONTRACTS A29): one job and everything hanging off it. All of it is a job-moderation decision. ----
adminRoutes.get('/api/admin/jobs/:jobId/360', allow('jobs.moderate'), job, wrap(job360.job360));
adminRoutes.put('/api/admin/jobs/:jobId/close', allow('jobs.moderate'), validate({ params: s.jobParams, body: j360.reasonedBody }), wrap(job360.closeJob));
adminRoutes.put('/api/admin/jobs/:jobId/fill', allow('jobs.moderate'), validate({ params: s.jobParams, body: j360.noteBody }), wrap(job360.fillJob));
adminRoutes.put('/api/admin/jobs/:jobId/reopen', allow('jobs.moderate'), validate({ params: s.jobParams, body: j360.noteBody }), wrap(job360.reopenJob));
adminRoutes.put('/api/admin/jobs/:jobId/restore', allow('jobs.moderate'), validate({ params: s.jobParams, body: j360.noteBody }), wrap(job360.restoreJob));
adminRoutes.put('/api/admin/jobs/:jobId/edit', allow('jobs.moderate'), validate({ params: s.jobParams, body: j360.editJobBody }), wrap(job360.editJob));
adminRoutes.put('/api/admin/jobs/:jobId/matches/exclude', allow('jobs.moderate'), validate({ params: s.jobParams, body: j360.excludeMatchBody }), wrap(job360.excludeMatch));
adminRoutes.delete('/api/admin/jobs/:jobId/matches/:workerId', allow('jobs.moderate'), validate({ params: j360.jobWorkerParams }), wrap(job360.includeMatch));
adminRoutes.put('/api/admin/applications/:applicationId/close', allow('jobs.moderate'), validate({ params: j360.applicationParams, body: j360.reasonedBody }), wrap(job360.closeApplication));
adminRoutes.put('/api/admin/applications/:applicationId/reopen', allow('jobs.moderate'), validate({ params: j360.applicationParams, body: j360.noteBody }), wrap(job360.reopenApplication));
adminRoutes.put('/api/admin/interviews/:interviewId/cancel', allow('jobs.moderate'), validate({ params: j360.interviewParams, body: j360.reasonedBody }), wrap(job360.cancelInterview));
adminRoutes.delete('/api/admin/invites/:inviteId', allow('jobs.moderate'), validate({ params: j360.inviteParams, body: j360.reasonedBody }), wrap(job360.revokeInvite));

// User 360 actions on one person (CONTRACTS A30).
adminRoutes.post('/api/admin/users/:userId/restore', allow('users.delete'), validate({ params: s.userParams, body: p.optionalReasonBody }), wrap(people.restore));
adminRoutes.put('/api/admin/users/:userId/verification/reset', allow('verification.decide'), validate({ params: s.userParams, body: p.reasonBody }), wrap(people.resetVerification));
adminRoutes.delete('/api/admin/users/:userId/media/:kind', allow('users.ban'), validate({ params: p.mediaParams, body: p.reasonBody }), wrap(people.removeMedia));
adminRoutes.put('/api/admin/users/:userId/posting/suspend', allow('users.ban'), validate({ params: s.userParams, body: p.reasonBody }), wrap(people.suspendPosting));
adminRoutes.put('/api/admin/users/:userId/posting/restore', allow('users.ban'), validate({ params: s.userParams, body: p.optionalReasonBody }), wrap(people.restorePosting));
adminRoutes.put('/api/admin/users/:userId/unlocks/:unlockId/revoke', allow(revokeUnlockPermission), validate({ params: p.unlockParams, body: p.revokeUnlockBody }), wrap(people.revokeUnlock));
adminRoutes.put('/api/admin/users/:userId/unlocks/:unlockId/reinstate', allow('users.ban'), validate({ params: p.unlockParams, body: p.optionalReasonBody }), wrap(people.reinstateUnlock));
adminRoutes.put('/api/admin/users/:userId/password', allow('users.credentials'), validate({ params: s.userParams, body: s.temporaryPasswordBody }), wrap(people.setTemporaryPassword));
adminRoutes.post('/api/admin/users/:userId/sessions/revoke', allow('users.ban'), validate({ params: s.userParams, body: p.optionalReasonBody }), wrap(people.signOutEverywhere));
adminRoutes.post('/api/admin/users/:userId/notes', allow('users.view'), validate({ params: s.userParams, body: p.noteBody }), wrap(people.addNote));
