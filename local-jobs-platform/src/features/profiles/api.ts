import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';

/** Public employer fields only: no phone, PAN, GST or document references (CONTRACTS §4). */
export interface PublicEmployer {
  profile: {
    user_id?: string;
    business_name: string;
    business_type?: string;
    city?: string;
    state?: string;
    description?: string;
    industry?: string;
    employee_count?: string | number;
    company_logo_url?: string;
    average_rating?: number;
    total_hires?: number;
    verification_status?: string;
  };
  activeJobs?: {
    id: string;
    title: string;
    city?: string;
    employment_type?: string;
    salary_min?: number | null;
    salary_max?: number | null;
    salary_type?: string;
  }[];
}

/**
 * Visible to an employer only after shortlisting or an approved connection (CONTRACTS §4, §6 A16).
 * `phone` is null unless `contact_unlocked`; Aadhaar and private documents are never sent.
 */
export interface PublicWorker {
  user_id?: string;
  full_name: string;
  city?: string;
  state?: string;
  photo_url?: string;
  bio?: string;
  skills?: string[];
  experience_years?: number;
  verification_status?: string;
  average_rating?: number;
  total_ratings?: number;
  contact_unlocked: boolean;
  phone: string | null;
}

export const profileKeys = {
  publicEmployer: (id: string) => ['profiles', 'public-employer', id] as const,
  publicWorker: (id: string) => ['profiles', 'public-worker', id] as const,
};

export function usePublicEmployer(employerId: string | undefined) {
  return useQuery({
    queryKey: profileKeys.publicEmployer(employerId ?? ''),
    queryFn: async () => (await api.get(`/api/public/employers/${employerId}`)).data.data as PublicEmployer,
    enabled: Boolean(employerId),
  });
}

export function usePublicWorker(workerId: string | undefined) {
  return useQuery({
    queryKey: profileKeys.publicWorker(workerId ?? ''),
    queryFn: async () => (await api.get(`/api/public/workers/${workerId}`)).data.data as PublicWorker,
    enabled: Boolean(workerId),
  });
}
