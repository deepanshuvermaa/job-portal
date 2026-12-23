import faqData from '../../data/faq.json';
import type { AuthUser } from '../../platform/auth/authenticate';
import { AppError } from '../../platform/http/app-error';
import { resolveGeo } from '../jobs/geo';
import * as repo from './repository';
import type { PublicJobsQuery, SalaryInsightsQuery } from './schemas';

const STATS_TTL_MS = 60 * 60 * 1000;
const MAX_LOGOS = 20;
const EMPLOYER_ACTIVE_JOBS = 10;

let statsCache: { value: Awaited<ReturnType<typeof repo.stats>>; expiresAt: number } | undefined;

/** Public and cached for an hour: the landing and login pages read it on every visit. */
export async function stats() {
  if (statsCache && statsCache.expiresAt > Date.now()) return statsCache.value;
  const value = await repo.stats();
  statsCache = { value, expiresAt: Date.now() + STATS_TTL_MS };
  return value;
}

export const faq = () => faqData;

interface BadgeColumns {
  employer_id: string | null;
  business_name: string | null;
  company_logo_url: string | null;
  employer_verification_status: string | null;
}

/** Public job cards carry an employer badge, never the employer's id or contact details. */
export function badge<T extends BadgeColumns>(row: T) {
  const { employer_id: _id, business_name, company_logo_url, employer_verification_status, ...job } = row;
  const employer =
    business_name === null
      ? null
      : { business_name, logo_url: company_logo_url, is_verified: employer_verification_status === 'approved' };
  return { ...job, employer };
}

export async function openJobs(query: PublicJobsQuery) {
  const { lat, lng, radius_km, ...filters } = query;
  const geo = await resolveGeo({ lat, lng, radius_km, city: filters.city });
  const { rows, total } = await repo.listOpenJobs({ ...filters, geo });
  return { rows: rows.map(badge), page: { page: query.page, limit: query.limit, total } };
}

export async function openJob(jobId: string) {
  const row = await repo.findOpenJob(jobId);
  if (!row) throw AppError.notFound('Job not found');
  const { employer_city, employer_state, employer_description, employer_industry, employer_employee_count, ...rest } = row;
  const job = badge(rest);
  return {
    ...job,
    employer: job.employer && {
      ...job.employer,
      city: employer_city,
      state: employer_state,
      description: employer_description,
      industry: employer_industry,
      employee_count: employer_employee_count,
    },
  };
}

export const testimonials = () => repo.activeTestimonials();
export const employerLogos = () => repo.employerLogos(MAX_LOGOS);

export async function salaryInsights(query: SalaryInsightsQuery) {
  const result = await repo.salaryInsights(query);
  return {
    avg_salary: result.avg_salary ?? 0,
    min_salary: result.min_salary ?? 0,
    max_salary: result.max_salary ?? 0,
    sample_size: result.sample_size,
    job_type: query.job_type ?? null,
    city: query.city ?? null,
  };
}

export async function employerProfile(employerId: string) {
  const row = await repo.findApprovedEmployer(employerId);
  if (!row) throw AppError.notFound('Employer not found');
  const { is_verified, ...profile } = row;
  const activeJobs = await repo.openJobsOfEmployer(employerId, EMPLOYER_ACTIVE_JOBS);
  return { profile: { ...profile, user: { is_verified } }, activeJobs };
}

/**
 * An employer may see a worker only with a real relationship, and the phone only once contact is
 * unlocked (CONTRACTS §4). This is what makes the paid unlock meaningful.
 */
export async function workerProfile(viewer: AuthUser, workerId: string) {
  const access = await repo.employerAccessToWorker(viewer.userId, workerId);
  if (!access.related) throw AppError.forbidden('You can view this profile after shortlisting the worker');
  const row = await repo.findWorkerForEmployer(workerId);
  if (!row) throw AppError.notFound('Worker not found');
  const { phone, contact_phone, is_verified, ...profile } = row;
  return {
    ...profile,
    contact_unlocked: access.unlocked,
    phone: access.unlocked ? phone : null,
    contact_phone: access.unlocked ? contact_phone : null,
    user: { is_verified },
  };
}
