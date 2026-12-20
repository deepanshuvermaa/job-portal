/**
 * Every notification the product sends and the parameters its text needs (WAVE2_DESIGN §2).
 * This is the contract modules enqueue against. Wording (EN/HI), WhatsApp template names and
 * channel rules live in the notify template registry, which must cover every key here.
 * Times are ISO 8601 strings; money is integer paise.
 */
import type { ApplicationClosedReason } from '../../domain/constants';
import type { JsonValue } from '../db/database.types';

export interface NotificationCatalog {
  application_received: { applicationId: string; jobId: string; jobTitle: string; workerName: string };
  application_shortlisted: { applicationId: string; jobId: string; jobTitle: string; employerName: string };
  /** The application closed without the worker doing anything: the job filled or was taken down (CONTRACTS A21). */
  application_closed: { applicationId: string; jobTitle: string; reason: ApplicationClosedReason };
  application_rejected: { applicationId: string; jobId: string; jobTitle: string; employerName: string; note: string | null };
  application_withdrawn: { applicationId: string; jobId: string; jobTitle: string; workerName: string };
  /** The worker did not answer the employer's hire confirmation for 7 days, so it no longer stands. */
  hire_offer_lapsed: { applicationId: string; jobId: string; jobTitle: string; workerName: string };
  contact_unlocked: { employerName: string };
  interview_scheduled: { interviewId: string; jobTitle: string; employerName: string; scheduledAt: string; location: string | null };
  interview_cancelled: { interviewId: string; jobTitle: string; employerName: string };
  interview_reminder_24h: { interviewId: string; jobTitle: string; scheduledAt: string };
  interview_reminder_2h: { interviewId: string; jobTitle: string; scheduledAt: string };
  interview_response: {
    interviewId: string;
    jobTitle: string;
    workerName: string;
    response: 'accepted' | 'declined' | 'reschedule_requested';
  };
  hire_confirm_request: { applicationId: string; jobTitle: string };
  hired: { applicationId: string; jobTitle: string };
  review_prompt: { applicationId: string; jobId: string; jobTitle: string };
  job_alert_digest: { count: number; city: string };
  /** `distanceKm` is null when the worker or the job has no coordinates. */
  job_alert_instant: { jobId: string; jobTitle: string; city: string; distanceKm: number | null };
  /** An employer asked this worker to apply (CONTRACTS A27). */
  job_invite: { jobId: string; jobTitle: string; employerName: string; city: string };
  job_approved: { jobId: string; jobTitle: string };
  /** The job reached its expiry date and the daily task closed it (#5); the employer can open it again. */
  job_expired: { jobId: string; jobTitle: string };
  /** An admin changed a job the employer owns (CONTRACTS A29); `reasonCode` is a REJECTION_REASONS preset, `reason` the admin's note. */
  job_admin_update: { jobId: string; jobTitle: string; action: 'closed' | 'reopened' | 'filled' | 'restored' | 'edited'; reason: string | null; reasonCode?: string | null };
  /** An admin cancelled an interview; both sides are told, each with the other party's name. */
  interview_cancelled_by_admin: { interviewId: string; jobTitle: string; otherName: string; reason: string | null; reasonCode?: string | null };
  /** An admin put back an application they had closed. */
  application_reopened: { applicationId: string; jobTitle: string };
  /** `reasonCode` is a REJECTION_REASONS preset, shown in the recipient's language; `reason` is the admin's note. */
  job_rejected: { jobId: string; jobTitle: string; reason: string | null; reasonCode?: string | null };
  payment_receipt: { invoiceNo: string; totalPaise: number; credits: number };
  account_verified: Record<string, never>;
  account_rejected: { reason: string | null; reasonCode?: string | null };
  /** The reporter hears how their report ended: `acted` when the job came down or the account was dealt with, else `reviewed`. */
  report_resolved: { reportId: string; outcome: 'acted' | 'reviewed' };
  /** An admin paused this employer's posting (CONTRACTS A30); their jobs are hidden until it is lifted. */
  posting_suspended: { reason: string | null; reasonCode?: string | null };
  posting_restored: Record<string, never>;
  /** An admin took a worker's contact away from the employer; `refunded` when the credit went back through the ledger. */
  contact_revoked: { workerName: string; refunded: boolean };
  /** An admin removed one piece of media from a profile; `kind` is what the person calls it. */
  media_removed: { kind: 'photo' | 'voice' | 'document'; reason: string | null; reasonCode?: string | null };
  /** An admin sent a verified or rejected profile back to pending and asks for the documents again. */
  verification_reset: { reason: string | null; reasonCode?: string | null };
  /** Carries free text from callers that predate the catalog (modules/notifications `notify`). In-app and push only. */
  generic_notice: { type: string; title: string; message: string; link: string | null; metadata: Record<string, JsonValue> };
}

export type NotificationTemplate = keyof NotificationCatalog;
