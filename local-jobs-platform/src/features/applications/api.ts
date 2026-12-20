import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { usePagedList } from '../../shared/lib/paging';
import type { ApplicationStatus } from '../../types';

export type { ApplicationStatus };

export interface ApplicationInterview {
  id: string;
  scheduled_at: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'no-show';
  worker_response: 'pending' | 'accepted' | 'declined' | 'reschedule_requested';
}

/** The hire state both lists share: who has confirmed so far. */
export interface HireState {
  status: string;
  hire_confirmed_by_employer_at?: string | null;
  hire_confirmed_by_worker_at?: string | null;
}

/** GET /api/workers/applications: each application with a reduced `jobs` object. */
export interface WorkerApplication {
  id: string;
  job_id: string;
  status: ApplicationStatus;
  created_at: string;
  updated_at?: string;
  employer_notes?: string | null;
  applied_at?: string;
  status_updated_at?: string;
  hired_at?: string | null;
  hire_confirmed_by_employer_at?: string | null;
  hire_confirmed_by_worker_at?: string | null;
  /** Set when the system closed the application (status `rejected`): the job filled, was closed by its employer, or went away. */
  closed_reason?: 'job_filled' | 'job_closed' | 'job_removed' | 'employer_removed' | 'admin_removed' | null;
  /** The newest interview for this application, if any. */
  interview?: ApplicationInterview | null;
  jobs?: {
    id: string;
    title: string;
    city?: string;
    employment_type?: string;
    salary_min?: number | null;
    salary_max?: number | null;
    status?: string;
    employer_name?: string;
  } | null;
}

/** Applications the worker can still withdraw. */
export const WITHDRAWABLE: ApplicationStatus[] = ['pending', 'shortlisted'];

export const applicationKeys = {
  worker: ['applications', 'worker'] as const,
  forJob: (jobId: string) => ['applications', 'job', jobId] as const,
};

/** Page sizes the server defaults to for these lists (CONTRACTS A38). */
export const APPLICATIONS_PAGE_SIZE = 20;

export async function updateApplicationStatus(applicationId: string, status: ApplicationStatus) {
  return (await api.put(`/api/employers/applications/${applicationId}`, { status })).data.data;
}

export async function withdrawApplication(applicationId: string) {
  return (await api.delete(`/api/workers/applications/${applicationId}`)).data.data;
}

/** The worker's applications, newest first, a page at a time: `data.items` and `data.total`. */
export function useWorkerApplications(enabled = true) {
  return usePagedList<WorkerApplication>(applicationKeys.worker, '/api/workers/applications', APPLICATIONS_PAGE_SIZE, { enabled });
}

/** One job's applicants, newest first, a page at a time. */
export function useEmployerApplicants<T = unknown>(jobId: string | undefined) {
  return usePagedList<T>(applicationKeys.forJob(jobId ?? ''), `/api/employers/jobs/${jobId}/applications`, APPLICATIONS_PAGE_SIZE, {
    enabled: Boolean(jobId),
  });
}

export function useUpdateApplicationStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ applicationId, status }: { applicationId: string; status: ApplicationStatus }) =>
      updateApplicationStatus(applicationId, status),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['applications'] }),
  });
}

export function useWithdrawApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: withdrawApplication,
    onSettled: () => queryClient.invalidateQueries({ queryKey: applicationKeys.worker }),
  });
}

/** Either side confirms the hire; the second confirmation makes it official. Repeating is harmless. */
export function useConfirmHire() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (applicationId: string) =>
      (await api.post(`/api/applications/${applicationId}/confirm-hire`)).data.data as { outcome: 'waiting' | 'hired'; job_filled: boolean },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['applications'] });
      // A final hire closes the open interview on the server; the card must not offer answers any more.
      queryClient.invalidateQueries({ queryKey: ['interviews'] });
    },
  });
}

/** A hire the user has not reviewed yet (GET /api/reviews/pending). */
export interface PendingReview {
  application_id: string;
  job_id: string;
  job_title: string;
  reviewee_id: string;
  reviewee_name: string | null;
}

export const reviewKeys = { pending: ['reviews', 'pending'] as const };

export function usePendingReviews(enabled = true) {
  return useQuery({
    queryKey: reviewKeys.pending,
    queryFn: async () => ((await api.get('/api/reviews/pending')).data.data ?? []) as PendingReview[],
    enabled,
  });
}

export function useSubmitReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { reviewee_id: string; job_id: string; rating: number; comment?: string }) =>
      (await api.post('/api/reviews', input)).data.data,
    onSettled: () => queryClient.invalidateQueries({ queryKey: reviewKeys.pending }),
  });
}
