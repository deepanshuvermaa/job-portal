/** Read-only admin views that span tables: user search, the User 360 pieces and the audit trail. */
import { sql } from 'kysely';
import { db } from '../../platform/db/db';
import { offsetOf, type Pagination } from '../../platform/http/pagination';
import type { AuditQuery } from './schemas';

const PANEL_LIMIT = 20;
const AUDIT_PANEL_LIMIT = 50;

const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

/**
 * The 10-digit phone a search for digits means: spaces and dashes dropped, then a leading +91, 91 or 0
 * removed. Null when the term is mostly letters, so it is a name search only.
 */
export function phoneDigitsOf(term: string): string | null {
  const compact = term.replace(/[\s-]/g, '');
  const digits = compact.replace(/\D/g, '');
  if (digits.length === 0 || digits.length / compact.length < 0.7) return null;
  if (compact.startsWith('+91') || (digits.length === 12 && digits.startsWith('91'))) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export async function searchUsers(term: string | undefined, page: Pagination, includeDeleted: boolean, role?: string) {
  const name = sql<string | null>`coalesce(wp.full_name, ep.business_name)`;
  let base = db
    .selectFrom('users as u')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'u.id')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'u.id');
  if (!includeDeleted) base = base.where('u.deleted_at', 'is', null);
  if (role) base = base.where('u.role', '=', role);
  if (term) {
    const like = `%${escapeLike(term)}%`;
    const phone = phoneDigitsOf(term);
    base = base.where(eb =>
      eb.or([
        ...(phone ? [eb('u.phone', 'like', `%${escapeLike(phone)}%`)] : []),
        eb('wp.full_name', 'ilike', like),
        eb('ep.business_name', 'ilike', like),
      ]),
    );
  }
  const [rows, count] = await Promise.all([
    base
      .select(['u.id', 'u.phone', 'u.role', 'u.is_active', 'u.deleted_at', 'u.created_at', name.as('name')])
      .orderBy('u.created_at', 'desc')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    base.select(eb => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
  ]);
  return { rows, total: count.total };
}

export function findAccount360(userId: string) {
  return db
    .selectFrom('users as u')
    .leftJoin('admin_roles as ar', 'ar.user_id', 'u.id')
    .select([
      'u.id', 'u.phone', 'u.email', 'u.role', 'u.is_active', 'u.is_verified', 'u.language', 'u.created_at', 'u.deleted_at',
      'u.deletion_requested_at', 'u.anonymised_at', 'u.terms_version', 'u.terms_accepted_at', 'u.whatsapp_opt_in', 'ar.role as admin_role',
      'u.banned_at', 'u.deleted_by', 'u.whatsapp_opt_in_at',
    ])
    .where('u.id', '=', userId)
    .executeTakeFirst();
}

const WORKER_FIELDS_360 = [
  'user_id', 'full_name', 'gender', 'date_of_birth', 'address', 'locality', 'city', 'state', 'pincode', 'contact_phone', 'bio',
  'skills', 'languages', 'experience_years', 'experience_band', 'shift', 'expected_salary', 'minimum_salary', 'joining_days',
  'preferred_job_types', 'preferred_locations', 'work_history', 'references',
  'aadhaar_last4', 'aadhaar_name', 'ocr_verified', 'ocr_confidence',
  'verification_status', 'rejection_code', 'rejection_reason', 'verified_at', 'verified_by',
  'photo_url', 'aadhaar_front_url', 'aadhaar_back_url', 'resume_url', 'voice_intro_url',
  'average_rating', 'total_ratings', 'total_hires', 'is_boosted', 'boost_expires_at', 'created_at', 'updated_at',
] as const;

const EMPLOYER_FIELDS_360 = [
  'user_id', 'business_name', 'business_type', 'industry', 'employee_count', 'description', 'contact_person', 'contact_phone',
  'address', 'locality', 'city', 'state', 'pincode', 'gst_number', 'pan_number', 'ocr_verified', 'ocr_confidence',
  'verification_status', 'rejection_code', 'rejection_reason', 'verified_at', 'verified_by', 'auto_approve_jobs', 'posting_suspended_at',
  'profile_photo_url', 'company_logo_url', 'gst_certificate_url', 'business_license_url', 'pan_card_url', 'visiting_card_url',
  'average_rating', 'total_ratings', 'total_hires', 'created_at', 'updated_at',
] as const;

/** Every profile field an admin may need to judge a person; the Aadhaar number itself is never stored (only the last four). */
export function workerProfile360(userId: string) {
  return db.selectFrom('worker_profiles').select(WORKER_FIELDS_360).where('user_id', '=', userId).executeTakeFirst();
}

export function employerProfile360(userId: string) {
  return db.selectFrom('employer_profiles').select(EMPLOYER_FIELDS_360).where('user_id', '=', userId).executeTakeFirst();
}

export function jobsOf(userId: string) {
  return db
    .selectFrom('jobs')
    .select(['id', 'title', 'city', 'status', 'created_at'])
    .where('employer_id', '=', userId)
    .orderBy('created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

export function applicationsOf(userId: string) {
  return db
    .selectFrom('applications as a')
    .leftJoin('jobs as j', 'j.id', 'a.job_id')
    .select(['a.id', 'a.job_id', 'j.title as job_title', 'a.status', 'a.created_at'])
    .where('a.worker_id', '=', userId)
    .orderBy('a.created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

export function paymentsOf(userId: string) {
  return db
    .selectFrom('credit_transactions')
    .select(['id', 'amount', 'credits', 'plan', 'status', 'created_at'])
    .where('employer_id', '=', userId)
    .orderBy('created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

export function ledgerOf(userId: string) {
  return db
    .selectFrom('credit_ledger')
    .select(['id', 'delta', 'balance_after', 'reason', 'ref_id', 'created_at'])
    .where('employer_id', '=', userId)
    .orderBy('created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

/** Contact unlocks where the user is either side, newest first, with both people's names and whether an admin revoked it. */
export function unlocksOf(userId: string) {
  return db
    .selectFrom('contact_unlocks as cu')
    .innerJoin('users as eu', 'eu.id', 'cu.employer_id')
    .leftJoin('employer_profiles as ep', 'ep.user_id', 'cu.employer_id')
    .innerJoin('users as wu', 'wu.id', 'cu.worker_id')
    .leftJoin('worker_profiles as wp', 'wp.user_id', 'cu.worker_id')
    .select([
      'cu.id', 'cu.employer_id', 'cu.worker_id', 'cu.application_id', 'cu.credits_spent', 'cu.paid', 'cu.created_at', 'cu.revoked_at',
      sql<string>`coalesce(ep.business_name, eu.phone)`.as('employer_name'),
      sql<string>`coalesce(wp.full_name, wu.phone)`.as('worker_name'),
    ])
    .where(eb => eb.or([eb('cu.employer_id', '=', userId), eb('cu.worker_id', '=', userId)]))
    .orderBy('cu.created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

/** Reports the user filed or is the subject of, with the other person's name and the job, so a row reads as a sentence. */
export function reportsAbout(userId: string) {
  return db
    .selectFrom('reports as r')
    .leftJoin('users as ru', 'ru.id', 'r.reporter_id')
    .leftJoin('worker_profiles as rwp', 'rwp.user_id', 'r.reporter_id')
    .leftJoin('employer_profiles as rep', 'rep.user_id', 'r.reporter_id')
    .leftJoin('users as tu', 'tu.id', 'r.reported_user_id')
    .leftJoin('worker_profiles as twp', 'twp.user_id', 'r.reported_user_id')
    .leftJoin('employer_profiles as tep', 'tep.user_id', 'r.reported_user_id')
    .leftJoin('jobs as j', 'j.id', 'r.reported_job_id')
    .select([
      'r.id', 'r.reason', 'r.status', 'r.reporter_id', 'r.reported_user_id', 'r.reported_job_id', 'r.created_at', 'j.title as reported_job_title',
      sql<string | null>`coalesce(rwp.full_name, rep.business_name, ru.phone)`.as('reporter_name'),
      sql<string | null>`coalesce(twp.full_name, tep.business_name, tu.phone)`.as('reported_name'),
    ])
    .where(eb => eb.or([eb('r.reported_user_id', '=', userId), eb('r.reporter_id', '=', userId)]))
    .orderBy('r.created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

/** Interviews the user is part of, with the job and the other side's name. */
export function interviewsOf(userId: string, role: 'worker' | 'employer') {
  const other = role === 'worker' ? 'employer' : 'worker';
  return db
    .selectFrom('scheduled_interviews as i')
    .leftJoin('jobs as j', 'j.id', 'i.job_id')
    .innerJoin('users as ou', 'ou.id', role === 'worker' ? 'i.employer_id' : 'i.worker_id')
    .leftJoin('worker_profiles as owp', 'owp.user_id', 'ou.id')
    .leftJoin('employer_profiles as oep', 'oep.user_id', 'ou.id')
    .select([
      'i.id', 'i.job_id', 'j.title as job_title', 'i.scheduled_at', 'i.status', 'i.worker_response',
      sql<string>`coalesce(owp.full_name, oep.business_name, ou.phone)`.as('other_name'),
      sql<string>`${sql.ref(other === 'worker' ? 'i.worker_id' : 'i.employer_id')}`.as('other_id'),
    ])
    .where(role === 'worker' ? 'i.worker_id' : 'i.employer_id', '=', userId)
    .orderBy('i.scheduled_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

/** "Invite to apply" rows the user sent (employer) or received (worker). */
export function invitesOf(userId: string, role: 'worker' | 'employer') {
  return db
    .selectFrom('job_invites as ji')
    .leftJoin('jobs as j', 'j.id', 'ji.job_id')
    .innerJoin('users as ou', 'ou.id', role === 'worker' ? 'ji.employer_id' : 'ji.worker_id')
    .leftJoin('worker_profiles as owp', 'owp.user_id', 'ou.id')
    .leftJoin('employer_profiles as oep', 'oep.user_id', 'ou.id')
    .select([
      'ji.id', 'ji.job_id', 'j.title as job_title', 'ji.created_at',
      sql<string>`coalesce(owp.full_name, oep.business_name, ou.phone)`.as('other_name'),
      sql<string>`${sql.ref(role === 'worker' ? 'ji.employer_id' : 'ji.worker_id')}`.as('other_id'),
    ])
    .where(role === 'worker' ? 'ji.worker_id' : 'ji.employer_id', '=', userId)
    .orderBy('ji.created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

/** Reviews the user wrote and reviews written about them, hidden ones included: the admin sees what the public does not. */
export function reviewsOf(userId: string) {
  return db
    .selectFrom('reviews as r')
    .leftJoin('worker_profiles as rwp', 'rwp.user_id', 'r.reviewer_id')
    .leftJoin('employer_profiles as rep', 'rep.user_id', 'r.reviewer_id')
    .leftJoin('worker_profiles as twp', 'twp.user_id', 'r.reviewee_id')
    .leftJoin('employer_profiles as tep', 'tep.user_id', 'r.reviewee_id')
    .leftJoin('jobs as j', 'j.id', 'r.job_id')
    .select([
      'r.id', 'r.reviewer_id', 'r.reviewee_id', 'r.rating', 'r.comment', 'r.created_at', 'j.title as job_title',
      sql<boolean>`r.is_visible is false`.as('hidden'),
      sql<string | null>`coalesce(rwp.full_name, rep.business_name)`.as('reviewer_name'),
      sql<string | null>`coalesce(twp.full_name, tep.business_name)`.as('reviewee_name'),
    ])
    .where(eb => eb.or([eb('r.reviewer_id', '=', userId), eb('r.reviewee_id', '=', userId)]))
    .orderBy('r.created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

export function notesOf(userId: string) {
  return db
    .selectFrom('admin_user_notes as n')
    .leftJoin('users as au', 'au.id', 'n.admin_id')
    .select(['n.id', 'n.note', 'n.created_at', 'au.phone as admin_phone'])
    .where('n.user_id', '=', userId)
    .orderBy('n.created_at', 'desc')
    .limit(AUDIT_PANEL_LIMIT)
    .execute();
}

const VERIFICATION_ACTIONS = ['verify_worker', 'verify_employer', 'reset_verification', 'worker_verification_resubmitted', 'employer_verification_resubmitted', 'employer_reverification_required'];

/** Every decision and re-submission on the profile, so a rejection can be read next to what came before it. */
export function verificationHistory(userId: string) {
  return db
    .selectFrom('admin_logs')
    .select(['id', 'admin_id', 'action', 'details', 'created_at'])
    .where('target_id', '=', userId)
    .where('action', 'in', VERIFICATION_ACTIONS)
    .orderBy('created_at', 'desc')
    .limit(PANEL_LIMIT)
    .execute();
}

export function auditAbout(userId: string) {
  return db
    .selectFrom('admin_logs')
    .select(['id', 'admin_id', 'action', 'details', 'created_at'])
    .where('target_id', '=', userId)
    .orderBy('created_at', 'desc')
    .limit(AUDIT_PANEL_LIMIT)
    .execute();
}

/** The audit trail with the actor's and the target's names joined, so a reader is not left with raw ids. */
export async function listAudit(filters: Omit<AuditQuery, 'page' | 'limit'>, page: Pagination) {
  let base = db
    .selectFrom('admin_logs as l')
    .leftJoin('users as au', 'au.id', 'l.admin_id')
    .leftJoin('users as tu', join => join.onRef('tu.id', '=', 'l.target_id').on('l.target_type', '=', 'user'))
    .leftJoin('worker_profiles as twp', 'twp.user_id', 'tu.id')
    .leftJoin('employer_profiles as tep', 'tep.user_id', 'tu.id')
    .leftJoin('jobs as tj', join => join.onRef('tj.id', '=', 'l.target_id').on('l.target_type', '=', 'job'));
  if (filters.action) base = base.where('l.action', '=', filters.action);
  if (filters.target_type) base = base.where('l.target_type', '=', filters.target_type);
  if (filters.target_id) base = base.where('l.target_id', '=', filters.target_id);
  if (filters.admin_id) base = base.where('l.admin_id', '=', filters.admin_id);
  const [rows, count] = await Promise.all([
    base
      .select([
        'l.id', 'l.admin_id', 'au.phone as admin_phone', 'l.action', 'l.target_type', 'l.target_id', 'l.details', 'l.created_at',
        sql<string | null>`coalesce(au.phone, l.admin_id)`.as('actor_name'),
        sql<string | null>`coalesce(twp.full_name, tep.business_name, tj.title, tu.phone)`.as('target_name'),
      ])
      .orderBy('l.created_at', 'desc')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    base.select(eb => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
  ]);
  return { rows, total: count.total };
}
