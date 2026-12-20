import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { getEmployerProfile, updateEmployerProfile } from '../../services/profiles';
import { uploadEmployerDocument } from '../../services/uploads';
import { jobKeys, type Job } from '../jobs/api';
import type { ProfileCompletion } from '../profile/api';

/** Exactly the fields GET /api/employers/workers/browse returns (CONTRACTS §4). */
export interface BrowseWorker {
  user_id: string;
  full_name: string;
  city?: string;
  state?: string;
  skills?: string[];
  experience_years?: number;
  photo_url?: string;
  bio?: string;
  minimum_salary?: number | null;
  joining_days?: string | number | null;
  verification_status?: string;
}

export interface BrowseFilters {
  search?: string;
  city?: string;
  skill?: string;
  experience?: number;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export const BROWSE_PAGE_SIZE = 20;

export const employerKeys = {
  browse: (filters: BrowseFilters, page: number) => ['employer', 'browse-workers', filters, page] as const,
};

export function useBrowseWorkers(filters: BrowseFilters, page: number) {
  return useQuery({
    queryKey: employerKeys.browse(filters, page),
    queryFn: async () => {
      const { data } = await api.get('/api/employers/workers/browse', {
        params: { ...filters, page, limit: BROWSE_PAGE_SIZE },
      });
      return { workers: (data.data ?? []) as BrowseWorker[], pagination: data.pagination as Pagination | undefined };
    },
    placeholderData: keepPreviousData,
  });
}

/** The employer's own profile; private document fields hold `cld:` refs or legacy URLs. */
export interface EmployerProfile {
  user_id: string;
  business_name?: string;
  business_type?: string;
  industry?: string;
  employee_count?: string;
  contact_person?: string;
  contact_phone?: string;
  description?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  locality?: string | null;
  gst_number?: string;
  pan_number?: string;
  company_logo_url?: string;
  profile_photo_url?: string;
  visiting_card_url?: string;
  verification_status?: string;
  /** True when an approved business changed GST, PAN or documents and awaits a new check. */
  reverification_needed?: boolean;
  /** Computed by the server; the app only shows it. */
  completion?: ProfileCompletion;
  rejection_code?: string | null;
  rejection_reason?: string | null;
  gst_certificate_url?: string | null;
  business_license_url?: string | null;
  pan_card_url?: string | null;
  average_rating?: number;
  total_ratings?: number;
  total_hires?: number;
  user?: { phone?: string } | null;
}

export type EmployerProfileUpdate = Pick<
  EmployerProfile,
  | 'business_name'
  | 'business_type'
  | 'contact_person'
  | 'contact_phone'
  | 'city'
  | 'state'
  | 'pincode'
  | 'locality'
  | 'address'
  | 'description'
  | 'industry'
  | 'employee_count'
  | 'gst_number'
  | 'pan_number'
>;

export interface JobAnalytics {
  job: Job & { expiry_date?: string | null };
  applicationStats: Record<'pending' | 'shortlisted' | 'hired' | 'rejected' | 'withdrawn', number>;
  totalApplications: number;
  totalViews: number;
}

export interface JobTemplate {
  id: string;
  template_name: string;
  title: string;
  description?: string;
  city?: string;
  employment_type?: string;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_type?: string;
}

export type JobStatusAction = 'close' | 'reopen' | 'extend';

export const employerDataKeys = {
  profile: ['employer', 'profile'] as const,
  analytics: (jobId: string) => ['employer', 'job-analytics', jobId] as const,
  templates: ['employer', 'templates'] as const,
};

export function useEmployerProfile() {
  return useQuery({
    queryKey: employerDataKeys.profile,
    queryFn: async () => (await getEmployerProfile()) as EmployerProfile,
  });
}

export function useUpdateEmployerProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: EmployerProfileUpdate) => updateEmployerProfile(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: employerDataKeys.profile }),
  });
}

export function useUploadEmployerDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, file }: { kind: string; file: File }) => uploadEmployerDocument(kind, file),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: employerDataKeys.profile }),
  });
}

/** Close, reopen or extend one of the employer's jobs; the job list refetches afterwards. */
export function useJobStatusAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ jobId, action }: { jobId: string; action: JobStatusAction }) => {
      const body = action === 'extend' ? { days: 30 } : undefined;
      return (await api.put(`/api/employers/jobs/${jobId}/${action}`, body)).data.data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: jobKeys.employerJobs }),
  });
}

export function useJobAnalytics(jobId: string | undefined) {
  return useQuery({
    queryKey: employerDataKeys.analytics(jobId ?? ''),
    queryFn: async () => (await api.get(`/api/employers/jobs/${jobId}/analytics`)).data.data as JobAnalytics,
    enabled: Boolean(jobId),
  });
}

export function useJobTemplates() {
  return useQuery({
    queryKey: employerDataKeys.templates,
    queryFn: async () => (await api.get('/api/employers/templates')).data.data as JobTemplate[],
  });
}

export function useDeleteJobTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (templateId: string) => (await api.delete(`/api/employers/templates/${templateId}`)).data.data,
    onSettled: () => queryClient.invalidateQueries({ queryKey: employerDataKeys.templates }),
  });
}

export function useCreateJobFromTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (templateId: string) => (await api.post(`/api/employers/templates/${templateId}/create-job`)).data.data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jobKeys.employerJobs }),
  });
}
