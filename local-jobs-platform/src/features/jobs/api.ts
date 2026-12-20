import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import type { MatchReasons, MatchTier } from '../matching/api';
import { usePagedList, type PagedList } from '../../shared/lib/paging';

export interface JobEmployer {
  user_id?: string;
  business_name?: string;
  business_type?: string;
  industry?: string;
  city?: string;
  address?: string;
  employee_count?: string | number;
  average_rating?: number;
  contact_person?: string;
  verification_status?: string;
  /** Set by GET /api/public/jobs, which sends a reduced employer object. */
  is_verified?: boolean;
  logo_url?: string | null;
}

/** The job fields the UI reads. GET /api/jobs/:id never includes contact_phone/contact_email (CONTRACTS §4). */
export interface Job {
  id: string;
  title: string;
  status?: string;
  description?: string;
  city?: string;
  location?: string;
  employment_type?: string;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_type?: string;
  is_featured?: boolean;
  incentives?: string;
  required_skills?: string[];
  assets_required?: string[] | string;
  working_hours?: string;
  working_days?: string;
  department?: string;
  role_title?: string;
  job_type?: string;
  vacancies?: number;
  min_age?: number;
  max_age?: number;
  education_required?: string;
  qualification?: string;
  gender_preference?: string;
  gender?: string;
  experience_required?: number | null;
  benefits?: string[];
  perks_benefits?: string[];
  contact_person?: string;
  created_at?: string;
  employer_id?: string;
  interview_location?: string;
  perks?: string[];
  role?: string;
  /** Owner-only: why a held job waits for review (stable codes), when it was held for its content. */
  moderation_reasons?: string[];
  /** Set when an admin rejected the job (status stays `cancelled`). */
  rejection_reason?: string | null;
  rejection_note?: string | null;
  is_remote?: boolean;
  /** Only on /api/workers/jobs/recommended results. `match_tier` and `match_reasons` come with it (CONTRACTS A27). */
  match_score?: number;
  match_tier?: MatchTier;
  match_reasons?: MatchReasons;
  /** When an employer invited the signed-in worker to this job: on the feed, the invites list and the job detail. */
  invited_at?: string | null;
  /** Km from the searched point or the worker's city; only when a location was part of the search. */
  distance_km?: number | null;
  employer?: JobEmployer | null;
  employer_profiles?: JobEmployer | null;
}

/** Filters understood by GET /api/public/jobs (the only search endpoint that applies all of them). */
export interface JobSearchFilters {
  keyword?: string;
  city?: string;
  category?: string;
  employment_type?: string;
  is_remote?: boolean;
  min_salary?: number;
  /** Worker's years of experience: shows jobs that need this much or less. */
  experience_level?: number;
  qualification?: string;
  /** With `city` (or `lat`/`lng`): only jobs within this many km. One of RADIUS_OPTIONS_KM. */
  radius_km?: RadiusKm;
}

/** The radius chips offered in the feed; the API accepts exactly these. */
export const RADIUS_OPTIONS_KM = [5, 10, 20, 50] as const;
export type RadiusKm = (typeof RADIUS_OPTIONS_KM)[number];

export interface SavedJob {
  id: string;
  job_id: string;
  created_at: string;
  job: Job | null;
}

interface Page<T> {
  items: T[];
  page: number;
  totalPages: number;
}

export const JOB_PAGE_SIZE = 20;
/** The server's default page for the employer's jobs and saved jobs (CONTRACTS A38). */
export const LONG_LIST_PAGE_SIZE = 50;

export const jobKeys = {
  search: (filters: JobSearchFilters) => ['jobs', 'search', filters] as const,
  recommended: (filters: JobSearchFilters) => ['jobs', 'recommended', filters] as const,
  detail: (id: string) => ['jobs', 'detail', id] as const,
  saved: ['jobs', 'saved'] as const,
  appliedState: (id: string) => ['jobs', 'applied-state', id] as const,
  employerJobs: ['jobs', 'employer'] as const,
  /** Under `employerJobs`, so every change that refreshes the list refreshes this too. */
  employerJob: (id: string) => ['jobs', 'employer', id] as const,
};

/** One page of a filtered job list: the newest-first public list, or the worker's best matches (same filters). */
async function jobsPage(url: string, filters: JobSearchFilters, page: number): Promise<Page<Job>> {
  const { data } = await api.get(url, { params: { ...filters, page, limit: JOB_PAGE_SIZE } });
  const items = (data.data ?? []) as Job[];
  const totalPages = data.pagination?.totalPages ?? (items.length === JOB_PAGE_SIZE ? page + 1 : page);
  return { items, page, totalPages };
}

export async function getJob(jobId: string): Promise<Job> {
  return (await api.get(`/api/jobs/${jobId}`)).data.data;
}

export async function applyToJob(jobId: string, payload: { cover_letter: string | null; expected_salary: number | null }) {
  return (await api.post(`/api/workers/jobs/${jobId}/apply`, payload)).data.data;
}

export async function createJob(payload: Record<string, unknown>) {
  return (await api.post('/api/employers/jobs', payload)).data.data;
}

export async function updateJob(jobId: string, payload: Record<string, unknown>) {
  return (await api.put(`/api/employers/jobs/${jobId}`, payload)).data.data as { status: string; moderation_reasons?: string[] };
}

export async function setJobSaved(jobId: string, saved: boolean) {
  const url = `/api/workers/jobs/${jobId}/save`;
  return (await (saved ? api.post(url) : api.delete(url))).data.data;
}

/** Paged job search with "load more"; used by the worker feed and the public /jobs page. */
export function useJobSearch(filters: JobSearchFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: jobKeys.search(filters),
    queryFn: ({ pageParam }) => jobsPage('/api/public/jobs', filters, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled,
  });
}

/** Jobs ranked for the signed-in worker within the feed's filters, each with a `match_score`, with "load more" (QW-04). */
export function useRecommendedJobs(filters: JobSearchFilters, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: jobKeys.recommended(filters),
    queryFn: ({ pageParam }) => jobsPage('/api/workers/jobs/recommended', filters, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled,
  });
}

export function useJob(jobId: string | undefined) {
  return useQuery({
    queryKey: jobKeys.detail(jobId ?? ''),
    queryFn: () => getJob(jobId as string),
    enabled: Boolean(jobId),
  });
}

/**
 * Jobs with an apply on the way. The button only shows `isPending` after a render, so without this a double tap
 * (or the invite banner and the apply card together) sent two requests and showed "already applied" (QW-06).
 */
const applyInFlight = new Set<string>();

export function useApplyToJob(jobId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (payload: { cover_letter: string | null; expected_salary: number | null }) => applyToJob(jobId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: jobKeys.appliedState(jobId) });
      queryClient.invalidateQueries({ queryKey: ['applications'] });
    },
    onSettled: () => {
      applyInFlight.delete(jobId);
    },
  });
  const mutate: typeof mutation.mutate = (variables, options) => {
    if (applyInFlight.has(jobId)) return;
    applyInFlight.add(jobId);
    mutation.mutate(variables, options);
  };
  return { ...mutation, mutate };
}

/** `applied` is false for a withdrawn application, so the job page can offer "Apply again". */
export interface AppliedState {
  applied: boolean;
  status: string | null;
}

export function useJobAppliedState(jobId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: jobKeys.appliedState(jobId ?? ''),
    queryFn: async () => (await api.get(`/api/workers/jobs/${jobId}/is-applied`)).data.data as AppliedState,
    enabled: Boolean(jobId) && enabled,
  });
}

/** Saved jobs, newest first, 50 a page. */
export function useSavedJobs(enabled = true) {
  return usePagedList<SavedJob>(jobKeys.saved, '/api/workers/saved-jobs', LONG_LIST_PAGE_SIZE, { enabled });
}

export function useSetJobSaved() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ jobId, saved }: { jobId: string; saved: boolean }) => setJobSaved(jobId, saved),
    onSettled: () => queryClient.invalidateQueries({ queryKey: jobKeys.saved }),
  });
}

/** The employer's jobs, newest first, 50 a page; `employerJobCounts(data)` gives every job's status count. */
export function useEmployerJobs() {
  return usePagedList<Job>(jobKeys.employerJobs, '/api/employers/jobs', LONG_LIST_PAGE_SIZE);
}

/** One of the employer's own jobs with its owner-only fields (GET /api/employers/jobs/:jobId), for the edit form. */
export function useEmployerJob(jobId: string | undefined) {
  return useQuery({
    queryKey: jobKeys.employerJob(jobId ?? ''),
    queryFn: async () => (await api.get(`/api/employers/jobs/${jobId}`)).data.data as Job,
    enabled: Boolean(jobId),
  });
}

/** How many of the employer's jobs are in each status, over all pages (the server's `counts`). */
export function employerJobCounts(list: PagedList<Job> | undefined): Partial<Record<string, number>> {
  return (list?.extra.counts as Partial<Record<string, number>> | undefined) ?? {};
}

export function useCreateJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createJob,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jobKeys.employerJobs }),
  });
}

export function useUpdateJob(jobId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) => updateJob(jobId, payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jobKeys.employerJobs }),
  });
}
