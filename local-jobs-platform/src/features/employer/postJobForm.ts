export interface PostJobForm {
  title: string;
  description: string;
  job_type: string;
  department: string;
  role: string;
  employment_type: string;
  city: string;
  location: string;
  salary_min: string;
  salary_max: string;
  salary_type: string;
  incentives: string;
  working_hours: string;
  working_days: string;
  required_skills: string[];
  perks: string[];
  min_age: string;
  max_age: string;
  qualification: string;
  gender_preference: string;
  experience_required: string;
  contact_person: string;
  interview_location: string;
}

import { apiErrorDetails, apiFieldErrors } from '../../shared/lib/apiError';
import type { Job } from '../jobs/api';

export type PostJobErrors = Partial<Record<'title' | 'job_type' | 'description' | 'city' | 'salary_min' | 'salary_max' | 'min_age' | 'max_age', string>>;

/** Field order for focusing the first error. */
export const POST_JOB_ERROR_ORDER: (keyof PostJobErrors)[] = ['title', 'job_type', 'description', 'city', 'salary_min', 'salary_max', 'min_age', 'max_age'];

/** Mirrors the server's limits (modules/jobs/schemas.ts) so a wrong value is caught before the request. */
export const POST_JOB_LIMITS = { titleMax: 150, descriptionMax: 5000, payMin: 1, payMax: 1_000_000 } as const;

export const EMPTY_POST_JOB: PostJobForm = {
  title: '',
  description: '',
  job_type: '',
  department: '',
  role: '',
  employment_type: 'full-time',
  city: '',
  location: '',
  salary_min: '',
  salary_max: '',
  salary_type: 'monthly',
  incentives: '',
  working_hours: '',
  working_days: '',
  required_skills: [],
  perks: [],
  min_age: '',
  max_age: '',
  qualification: 'any',
  gender_preference: 'any',
  experience_required: 'fresher',
  contact_person: '',
  interview_location: '',
};

/** Experience levels map to the minimum years the backend stores. */
const EXPERIENCE_YEARS: Record<string, number> = { fresher: 0, '1-2': 1, '3-5': 3, '5+': 5 };

const num = (value: string) => (value ? Number(value) : null);

const payOutOfBounds = (value: string) => Boolean(value) && (Number(value) < POST_JOB_LIMITS.payMin || Number(value) > POST_JOB_LIMITS.payMax);

export function validatePostJob(form: PostJobForm): PostJobErrors {
  const errors: PostJobErrors = {};
  if (!form.title.trim()) errors.title = 'postJob.errTitle';
  if (!form.job_type) errors.job_type = 'postJob.errCategory';
  if (!form.description.trim()) errors.description = 'postJob.errDescription';
  if (!form.city.trim()) errors.city = 'postJob.errCity';
  if (payOutOfBounds(form.salary_min)) errors.salary_min = 'postJob.errPayBounds';
  if (payOutOfBounds(form.salary_max)) errors.salary_max = 'postJob.errPayBounds';
  if (!errors.salary_max && form.salary_min && form.salary_max && Number(form.salary_max) < Number(form.salary_min)) errors.salary_max = 'postJob.errSalaryRange';
  if (form.min_age && form.max_age && Number(form.max_age) < Number(form.min_age)) errors.max_age = 'postJob.errAgeRange';
  return errors;
}

/** The same body PostJob has always sent to POST /api/employers/jobs. */
export function toJobPayload(form: PostJobForm): Record<string, unknown> {
  return {
    title: form.title.trim(),
    description: form.description,
    job_type: form.job_type,
    department: form.department || null,
    role: form.role || null,
    employment_type: form.employment_type,
    city: form.city.trim(),
    location: form.location || null,
    salary_min: num(form.salary_min),
    salary_max: num(form.salary_max),
    salary_type: form.salary_type,
    incentives: form.incentives || null,
    working_hours: form.working_hours || null,
    working_days: form.working_days || null,
    required_skills: form.required_skills,
    perks: form.perks,
    min_age: num(form.min_age),
    max_age: num(form.max_age),
    qualification: form.qualification,
    gender_preference: form.gender_preference,
    experience_required: EXPERIENCE_YEARS[form.experience_required] ?? 0,
    contact_person: form.contact_person || null,
    interview_location: form.interview_location || null,
  };
}

/** What the server's field errors mean on this form; the message shown is ours, in the user's language. */
const SERVER_FIELD_ERRORS: Record<string, { field: keyof PostJobErrors; message: string }> = {
  title: { field: 'title', message: 'postJob.errTitle' },
  job_type: { field: 'job_type', message: 'postJob.errCategory' },
  description: { field: 'description', message: 'postJob.errDescription' },
  city: { field: 'city', message: 'postJob.errCity' },
  salary_min: { field: 'salary_min', message: 'postJob.errPayBounds' },
  salary_max: { field: 'salary_max', message: 'postJob.errPayBounds' },
  min_age: { field: 'min_age', message: 'postJob.errAgeRange' },
  max_age: { field: 'max_age', message: 'postJob.errAgeRange' },
};

/**
 * Field errors from a rejected save, for the fields this form shows; empty when none apply. `prefix` is where the job
 * sits in a larger body, such as `job.` when an admin posts for an employer.
 */
export function serverPostJobErrors(error: unknown, prefix = ''): PostJobErrors {
  const errors: PostJobErrors = {};
  for (const { path } of apiFieldErrors(error)) {
    const match = path.startsWith(prefix) ? SERVER_FIELD_ERRORS[path.slice(prefix.length)] : undefined;
    if (match) errors[match.field] = match.message;
  }
  return errors;
}

/** The limit named in a PLAN_LIMIT response, or null when the server did not send one. */
export function planLimitOf(error: unknown): number | null {
  const limit = Number(apiErrorDetails(error).limit);
  return Number.isInteger(limit) && limit > 0 ? limit : null;
}

const BAND_FOR_YEARS = (years: number | null | undefined) => (years == null || years < 1 ? 'fresher' : years < 3 ? '1-2' : years < 5 ? '3-5' : '5+');

/** The form for an existing job, so Edit starts from what is saved. */
export function toPostJobForm(job: Job): PostJobForm {
  const text = (value: string | null | undefined) => value ?? '';
  const amount = (value: number | string | null | undefined) => (value == null ? '' : String(Math.round(Number(value))));
  return {
    ...EMPTY_POST_JOB,
    title: job.title,
    description: text(job.description),
    job_type: text(job.job_type),
    department: text(job.department),
    role: text(job.role),
    employment_type: job.employment_type ?? EMPTY_POST_JOB.employment_type,
    city: text(job.city),
    location: job.location && job.location !== job.city ? job.location : '',
    salary_min: amount(job.salary_min),
    salary_max: amount(job.salary_max),
    salary_type: job.salary_type ?? EMPTY_POST_JOB.salary_type,
    incentives: text(job.incentives),
    working_hours: text(job.working_hours),
    working_days: text(job.working_days),
    required_skills: job.required_skills ?? [],
    perks: job.perks ?? [],
    min_age: amount(job.min_age),
    max_age: amount(job.max_age),
    qualification: job.qualification ?? EMPTY_POST_JOB.qualification,
    gender_preference: job.gender_preference ?? EMPTY_POST_JOB.gender_preference,
    experience_required: BAND_FOR_YEARS(job.experience_required),
    contact_person: text(job.contact_person),
    interview_location: text(job.interview_location),
  };
}

/**
 * The toast after a save: what happens to the job next, from the status the server decided.
 * Jobs go live at once; one with scam-like wording is live and also checked by our team afterwards.
 * `previousStatus` is set when editing; only a legacy draft can still be waiting.
 */
export function savedMessageKey(result: { status?: string; moderation_reasons?: string[] }, previousStatus?: string): string {
  if (result.status === 'open') return result.moderation_reasons?.includes('risky_phrase') ? 'postJob.liveChecked' : 'postJob.live';
  if (result.moderation_reasons?.includes('risky_phrase')) return 'postJob.heldForMoney';
  if (result.moderation_reasons?.length || previousStatus === 'open') return 'postJob.checking';
  return previousStatus ? 'postJob.savedForReview' : 'postJob.posted';
}
