/**
 * Vocabularies mirrored from the database CHECK constraints (CONTRACTS §2 and §6 A12),
 * the API error codes (CONTRACTS §4), limits and server-side pricing.
 */

export const ROLES = ['worker', 'employer', 'admin'] as const;
export type Role = (typeof ROLES)[number];
/** Roles a user may choose at signup. `admin` is only ever granted in SQL by the owner. */
export const SIGNUP_ROLES = ['worker', 'employer'] as const;

export const JOB_STATUSES = ['draft', 'open', 'closed', 'filled', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const APPLICATION_STATUSES = ['pending', 'shortlisted', 'hired', 'rejected', 'withdrawn'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
/** Why an application was closed for the worker (status `rejected`, `closed_reason` set): CONTRACTS A21. */
export const APPLICATION_CLOSED_REASONS = ['job_filled', 'job_removed', 'employer_removed', 'job_closed', 'admin_removed'] as const;
export type ApplicationClosedReason = (typeof APPLICATION_CLOSED_REASONS)[number];
/** `withdrawn` is the worker's own action, so employers may set every other status. */
export const EMPLOYER_APPLICATION_STATUSES = ['pending', 'shortlisted', 'hired', 'rejected'] as const;

export const VERIFICATION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const REPORT_STATUSES = ['pending', 'investigating', 'reviewed', 'resolved', 'dismissed'] as const;
export const REPORT_REASONS = ['fake_profile', 'spam', 'harassment', 'fraud', 'inappropriate_content', 'other'] as const;
export const INTERVIEW_STATUSES = ['scheduled', 'completed', 'cancelled', 'no-show'] as const;
/** Where a scheduled interview can move; `satisfies` keeps it inside the canonical list. */
export const INTERVIEW_OUTCOMES = ['completed', 'cancelled', 'no-show'] as const satisfies readonly (typeof INTERVIEW_STATUSES)[number][];
/** The worker's answer to an interview invitation (scheduled_interviews.worker_response, minus the initial `pending`). */
export const INTERVIEW_RESPONSES = ['accepted', 'declined', 'reschedule_requested'] as const;
export const INTERVIEW_TYPES = ['in-person', 'video', 'call'] as const;
export const EMPLOYMENT_TYPES = ['full-time', 'part-time', 'contract', 'daily-wage', 'temporary'] as const;
export const SALARY_TYPES = ['hourly', 'daily', 'monthly', 'fixed', 'negotiable'] as const;
export const BUSINESS_TYPES = ['individual', 'company', 'contractor', 'other'] as const;
export const GENDERS = ['male', 'female', 'other'] as const;
/** worker_profiles.experience_band, with the whole years each band stands for in `experience_years` (used by employer search). */
export const EXPERIENCE_BAND_YEARS = { fresher: 0, under_1: 0, '1_3': 1, '3_5': 3, '5_plus': 5 } as const;
export const EXPERIENCE_BANDS = Object.keys(EXPERIENCE_BAND_YEARS) as [ExperienceBand, ...ExperienceBand[]];
export type ExperienceBand = keyof typeof EXPERIENCE_BAND_YEARS;
export const SHIFTS = ['day', 'night', 'any'] as const;
export const WORKER_LANGUAGES = ['hi', 'en', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'pa', 'or', 'ml', 'ur'] as const;
/** `3` is kept for profiles saved before the four-chip picker. */
export const JOINING_OPTIONS = ['immediate', '3', '7', '15', '30'] as const;
/** Search radii offered in the feed, in km. */
export const SEARCH_RADIUS_KM = [5, 10, 20, 50] as const;
export const ALERT_FREQUENCIES = ['instant', 'daily', 'weekly'] as const;

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'ACCOUNT_SUSPENDED',
  /** #18: the verified number is not an Indian mobile (+91, starting 6–9). */
  'PHONE_NOT_SUPPORTED',
  'ACCOUNT_DELETED',
  'INSUFFICIENT_CREDITS',
  'ALREADY_APPLIED',
  'DAILY_LIMIT_REACHED',
  'JOB_NOT_OPEN',
  'EMPLOYER_NOT_IN_GOOD_STANDING',
  'JOB_FILLED',
  'WORKER_EXCLUDED',
  'OFFER_LAPSED',
  'ALREADY_HIRED',
  'APPLICATION_WITHDRAWN',
  'TRY_AGAIN',
  'PAYMENT_INVALID',
  'PLAN_LIMIT',
  'PAYMENTS_DISABLED',
  'PAYMENTS_NOT_CONFIGURED',
  'NOT_HIREABLE',
  'INTERVIEW_CLOSED',
  'NO_SHOW_WINDOW',
  'NO_SHOW_LIMIT',
  'VERIFICATION_REQUIRED',
  'CHECKOUT_IN_PROGRESS',
  'INTERVIEW_ALREADY_SCHEDULED',
  'POSTING_SUSPENDED',
  'CONTACT_REVOKED',
  /** Password sign-in: one answer for an unknown number and a wrong password, so neither can be told apart. */
  'WRONG_PASSWORD',
  'PASSWORD_LOCKED',
  /** A temporary password an admin set, not replaced in time. */
  'PASSWORD_EXPIRED',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const LIMITS = {
  PAGE_SIZE_DEFAULT: 20,
  PAGE_SIZE_MAX: 50,
  /** Deepest page any paged list serves (#12): past it OFFSET work grows with no real reader behind it. */
  PAGE_MAX: 200,
  /** The console's ceiling: authenticated, low-volume and filterable, so the audit log and user lists can go deep. */
  ADMIN_PAGE_MAX: 100_000,
  DAILY_APPLICATIONS: 10,
  USER_STATUS_CACHE_MS: 60_000,
  SIGNED_URL_TTL_SECONDS: 300,
  SEARCH_TERM_MAX: 50,
  JOB_EXTEND_MAX_DAYS: 90,
  /** Radius used when a search gives a location but no radius. */
  DEFAULT_RADIUS_KM: 20,
  CITY_SEARCH_RESULTS: 10,
  JOB_DEFAULT_LIFETIME_DAYS: 30,
  UPLOAD_MAX_BYTES: 5 * 1024 * 1024,
  /** A 30-second voice intro; Opus and AAC clips are well under this. */
  VOICE_MAX_BYTES: 1024 * 1024,
  /** New contact unlocks per employer per IST day. */
  UNLOCKS_PER_DAY: 50,
  /** Kinds of work a worker lists, the same cap as signup (QW-09). */
  WORKER_SKILLS_MAX: 3,
  /** While employers do not pay: unlocks of workers who have not applied to the employer, per employer per IST day. Default of unlock_contact(). */
  UNLOCKS_UNLINKED_PER_DAY: 10,
} as const;

/** credit_ledger.reason values. Idempotency is keyed on (reason, ref_id) (§6 A5). */
export const LEDGER_REASONS = {
  interviewSpend: 'interview_spend',
  subscriptionRenewal: 'subscription_renewal',
  freeMonthly: 'free_monthly',
  contactUnlock: 'contact_unlock',
} as const;

/** Documents stored as Cloudinary `authenticated` assets and served only through signed URLs. */
export const PRIVATE_DOCUMENT_KINDS = [
  'aadhaar_front',
  'aadhaar_back',
  'pan_card',
  'gst_certificate',
  'business_license',
  'resume',
] as const;
export type PrivateDocumentKind = (typeof PRIVATE_DOCUMENT_KINDS)[number];

export const WORKER_DOCUMENT_TYPES = ['photo', 'resume', 'aadhaar_front', 'aadhaar_back'] as const;
export const EMPLOYER_DOCUMENT_TYPES = [
  'gst_certificate',
  'business_license',
  'pan_card',
  'visiting_card',
  'business_logo',
] as const;

export const CREDIT_PACKS = [
  { id: 'pack_5', credits: 5, price: 149, per_credit: 29.8 },
  { id: 'pack_15', credits: 15, price: 399, per_credit: 26.6 },
  { id: 'pack_30', credits: 30, price: 699, per_credit: 23.3 },
  { id: 'pack_50', credits: 50, price: 999, per_credit: 19.98 },
] as const;

export const SUBSCRIPTION_PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: 0,
    credits_per_month: 2,
    max_active_jobs: 1,
    features: ['1 active job post', '2 interview credits/month', 'View applications'],
  },
  {
    id: 'starter',
    name: 'Starter',
    price: 499,
    credits_per_month: 15,
    max_active_jobs: 5,
    features: ['5 active jobs', '15 interview credits/month', 'Response time badge', 'GST invoice'],
  },
  {
    id: 'growth',
    name: 'Growth',
    price: 1499,
    credits_per_month: 50,
    max_active_jobs: 20,
    features: ['20 active jobs', '50 interview credits/month', '2 featured listings', 'Bulk actions', 'Priority support'],
  },
] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];

/** GST on credit packs and plans; listed prices already include it. */
export const GST_RATE_PERCENT = 18;
