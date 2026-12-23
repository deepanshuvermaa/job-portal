import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { getWorkerProfile, updateWorkerProfile } from '../../services/profiles';
import { uploadWorkerDocument } from '../../services/uploads';
import type { ProfileCompletion } from '../profile/api';

export interface WorkerProfile {
  user_id?: string;
  full_name?: string;
  contact_phone?: string;
  city?: string;
  state?: string;
  pincode?: string;
  address?: string;
  bio?: string;
  experience_years?: number;
  experience_band?: string | null;
  minimum_salary?: number | null;
  joining_days?: string | null;
  shift?: string | null;
  languages?: string[] | null;
  locality?: string | null;
  voice_intro_url?: string | null;
  skills?: string[];
  photo_url?: string | null;
  /** Computed by the server; the app only shows it. */
  completion?: ProfileCompletion;
  verification_status?: string;
  rejection_code?: string | null;
  rejection_reason?: string | null;
  /** A private `cld:` reference, never a link; only its presence matters here. */
  aadhaar_front_url?: string | null;
  /** The only part of the Aadhaar number the server ever sends. */
  aadhaar_last4?: string | null;
  /** The automatic ID check: `passed`, `name_mismatch`, `duplicate` or `unreadable`; null until it has read the last photo. */
  id_check?: string | null;
  average_rating?: number;
}

export type WorkerProfileUpdate = Omit<
  WorkerProfile,
  'user_id' | 'photo_url' | 'voice_intro_url' | 'completion' | 'verification_status' | 'average_rating' | 'aadhaar_front_url' | 'aadhaar_last4' | 'id_check'
>;

/** GET/PUT /api/job-alerts/preferences. The backend names the on/off switch `is_active`. */
export interface JobAlertPrefs {
  is_active: boolean;
  categories: string[];
  cities: string[];
  min_salary: number | null;
  frequency: 'instant' | 'daily' | 'weekly';
}

export const workerKeys = {
  profile: ['worker', 'profile'] as const,
  alertPrefs: ['worker', 'job-alert-prefs'] as const,
};

export function useWorkerProfile(enabled = true) {
  return useQuery({
    queryKey: workerKeys.profile,
    queryFn: async () => ((await getWorkerProfile()) ?? {}) as WorkerProfile,
    enabled,
  });
}

export function useUpdateWorkerProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: WorkerProfileUpdate) => updateWorkerProfile(update),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: workerKeys.profile }),
  });
}

export function useUploadWorkerPhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadWorkerDocument('photo', file) as Promise<{ url: string }>,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: workerKeys.profile }),
  });
}

export function useJobAlertPrefs() {
  return useQuery({
    queryKey: workerKeys.alertPrefs,
    queryFn: async () => {
      const prefs = (await api.get('/api/job-alerts/preferences')).data.data as Partial<JobAlertPrefs> | null;
      return {
        is_active: prefs?.is_active ?? true,
        categories: prefs?.categories ?? [],
        cities: prefs?.cities ?? [],
        min_salary: prefs?.min_salary ?? null,
        frequency: prefs?.frequency ?? 'daily',
      } satisfies JobAlertPrefs;
    },
  });
}

export function useSaveJobAlertPrefs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (prefs: JobAlertPrefs) => (await api.put('/api/job-alerts/preferences', prefs)).data.data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: workerKeys.alertPrefs }),
  });
}
