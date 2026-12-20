import { z } from 'zod';
import { EMPLOYMENT_TYPES, LIMITS, SALARY_TYPES, SEARCH_RADIUS_KM } from '../../domain/constants';
import type { FieldError } from '../../platform/http/app-error';
import { paginationQuery, searchTerm } from '../../platform/http/pagination';
import {
  blankToNull,
  idParam,
  optionalInt,
  optionalMobile,
  optionalPincode,
  optionalText,
  requiredText,
  textList,
} from '../../platform/http/validate';

/** Rupees per period. Mirrored by the post-job form (features/employer/postJobForm.ts). */
export const PAY_MIN = 1;
export const PAY_MAX = 1_000_000;
const money = blankToNull(
  z.coerce.number().min(PAY_MIN, 'Pay must be at least ₹1').max(PAY_MAX, 'Pay can be at most ₹10,00,000').nullable(),
).optional();

/** Columns shared by jobs and job templates. */
export const jobContentShape = {
  title: requiredText(150),
  description: requiredText(5000),
  job_type: requiredText(50),
  employment_type: z.enum(EMPLOYMENT_TYPES),
  city: requiredText(100),
  location: optionalText(300),
  state: optionalText(100),
  pincode: optionalPincode,
  salary_min: money,
  salary_max: money,
  salary_type: blankToNull(z.enum(SALARY_TYPES).nullable()).optional(),
  required_skills: textList(30, 50).optional(),
  experience_required: optionalInt(0, 60),
  education_required: optionalText(100),
  vacancies: optionalInt(1, 1000),
  benefits: textList(20, 100).optional(),
  working_hours: optionalText(100),
  contact_phone: optionalMobile,
  contact_email: blankToNull(z.string().trim().email().max(255).nullable()).optional(),
};

/**
 * Everything an employer may set on a job. Status, moderation, counters, featuring and
 * ownership are never client-settable; status changes go through close/reopen and admin review.
 */
const jobShape = {
  ...jobContentShape,
  department: optionalText(100),
  role: optionalText(100),
  incentives: optionalText(300),
  working_days: optionalText(100),
  perks: textList(20, 100).optional(),
  min_age: optionalInt(14, 100),
  max_age: optionalInt(14, 100),
  qualification: optionalText(100),
  gender_preference: optionalText(20),
  contact_person: optionalText(100),
  interview_location: optionalText(300),
  is_remote: z.boolean().optional(),
};

interface JobRanges {
  salary_min?: number | string | null;
  salary_max?: number | string | null;
  min_age?: number | null;
  max_age?: number | null;
}

/** Ordering rules between two fields; an edit applies them to the merged row, not just the patch. */
export function jobRangeIssues(job: JobRanges): FieldError[] {
  const issues: FieldError[] = [];
  if (job.salary_min != null && job.salary_max != null && Number(job.salary_min) > Number(job.salary_max)) {
    issues.push({ path: 'salary_min', message: 'Minimum salary cannot be more than maximum salary' });
  }
  if (job.min_age != null && job.max_age != null && job.min_age > job.max_age) {
    issues.push({ path: 'min_age', message: 'Minimum age cannot be more than maximum age' });
  }
  return issues;
}

const rangesOrdered = (job: JobRanges, ctx: z.RefinementCtx) => {
  for (const { path, message } of jobRangeIssues(job)) ctx.addIssue({ code: 'custom', message, path: [path] });
};

export const createJobBody = z.object(jobShape).superRefine(rangesOrdered);
export type CreateJobInput = z.infer<typeof createJobBody>;

export const updateJobBody = z.object(jobShape).partial().superRefine(rangesOrdered);
export type UpdateJobInput = z.infer<typeof updateJobBody>;

export const jobParams = z.object({ jobId: idParam });
export type JobParams = z.infer<typeof jobParams>;

export const extendJobBody = z.object({ days: z.coerce.number().int().min(1).max(LIMITS.JOB_EXTEND_MAX_DAYS).default(30) });
export type ExtendJobInput = z.infer<typeof extendJobBody>;

const radiusKm = z.coerce
  .number()
  .refine((km): km is (typeof SEARCH_RADIUS_KM)[number] => (SEARCH_RADIUS_KM as readonly number[]).includes(km))
  .optional()
  .catch(undefined);

/** Where to look: a point, or a named city, with an optional radius (one of the feed's radius chips). */
export const geoQueryShape = {
  lat: z.coerce.number().min(-90).max(90).optional().catch(undefined),
  lng: z.coerce.number().min(-180).max(180).optional().catch(undefined),
  radius_km: radiusKm,
};

export const optionalNumber = z.coerce.number().int().min(0).max(10_000_000).optional().catch(undefined);
export const optionalFilter = z.string().trim().min(1).max(100).optional();

/** The worker feed's filters. The public list and "best for you" take the same ones, so switching sort keeps them (QW-04). */
export const feedFilterShape = {
  keyword: searchTerm,
  city: searchTerm,
  category: optionalFilter,
  employment_type: optionalFilter,
  is_remote: z.enum(['true', 'false']).optional().catch(undefined),
  min_salary: optionalNumber,
  max_salary: optionalNumber,
  experience_level: optionalNumber,
  qualification: optionalFilter,
  ...geoQueryShape,
};
export type FeedFilterInput = z.infer<z.ZodObject<typeof feedFilterShape>>;

export const searchJobsQuery = paginationQuery.extend({
  city: z.string().trim().min(1).max(100).optional(),
  jobType: z.string().trim().min(1).max(50).optional(),
  ...geoQueryShape,
});
export type SearchJobsQuery = z.infer<typeof searchJobsQuery>;

export const recommendedQuery = paginationQuery.extend(feedFilterShape);
export type RecommendedQuery = z.infer<typeof recommendedQuery>;
