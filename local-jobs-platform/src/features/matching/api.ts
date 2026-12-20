import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import type { Job } from '../jobs/api';

export type MatchTier = 'good' | 'close';

/** The stable codes match_score() returns (CONTRACTS A27); the UI words them in the user's language. */
export interface MatchReasons {
  skills?: { matched: number; near: number; of: number };
  job_type?: 'same' | 'similar' | 'different' | 'unknown';
  distance_km?: number;
  preferred_location?: boolean;
  same_city?: boolean;
  pay?: 'fits' | 'close' | 'low' | 'unknown';
  experience?: 'meets' | 'close' | 'low';
  new?: boolean;
}

/** Public profile fields only: the phone stays hidden until the employer unlocks it. */
export interface SuggestedWorker {
  user_id: string;
  full_name: string;
  city: string | null;
  skills: string[] | null;
  experience_years: number | null;
  photo_url: string | null;
  verification_status: string;
  score: number;
  tier: MatchTier;
  reasons: MatchReasons;
  invited_at: string | null;
  unlocked: boolean;
}

export const SUGGESTED_PAGE_SIZE = 10;

export const matchingKeys = {
  suggested: (jobId: string) => ['matching', 'suggested', jobId] as const,
  invites: ['matching', 'invites'] as const,
};

export function useSuggestedWorkers(jobId: string | undefined, enabled = true) {
  return useInfiniteQuery({
    queryKey: matchingKeys.suggested(jobId ?? ''),
    queryFn: async ({ pageParam }) => {
      const { data } = await api.get(`/api/employers/jobs/${jobId}/suggested-workers`, { params: { page: pageParam, limit: SUGGESTED_PAGE_SIZE } });
      return { items: (data.data ?? []) as SuggestedWorker[], page: pageParam, totalPages: (data.pagination?.totalPages ?? 1) as number };
    },
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: Boolean(jobId) && enabled,
  });
}

/** Inviting twice is a no-op on the server, so a double tap cannot message the worker twice. */
export function useInviteWorker(jobId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (workerId: string) => (await api.post(`/api/employers/jobs/${jobId}/invites`, { worker_id: workerId })).data.data as { invited: true; already: boolean },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: matchingKeys.suggested(jobId) }),
  });
}

/** Open jobs that invited the signed-in worker, newest first. */
export function useMyInvites(enabled = true) {
  return useQuery({
    queryKey: matchingKeys.invites,
    queryFn: async () => ((await api.get('/api/workers/invites')).data.data ?? []) as Job[],
    enabled,
  });
}
