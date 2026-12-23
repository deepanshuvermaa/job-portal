import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';

/** Private document kinds served through signed URLs (CONTRACTS §4). */
export type DocumentKind = 'aadhaar_front' | 'aadhaar_back' | 'pan_card' | 'gst_certificate' | 'business_license' | 'resume';

/** Private uploads are stored as `cld:<public_id>`; older rows still hold a plain https URL. */
export const isPrivateRef = (stored: string) => stored.startsWith('cld:');

export async function getDocumentSignedUrl(userId: string, kind: DocumentKind): Promise<string> {
  const { data } = await api.get('/api/documents/signed-url', { params: { user_id: userId, kind } });
  return (data.data as { url: string }).url;
}

export interface AdminStats {
  totalWorkers: number;
  totalEmployers: number;
  totalJobs: number;
  totalApplications: number;
}

/** What the signed-in admin's role may do; the server enforces the same list (modules/admin/permissions.ts). */
export type AdminPermission =
  | 'dashboard.view' | 'queues.view' | 'verification.decide' | 'jobs.moderate' | 'reports.handle'
  | 'reviews.moderate' | 'users.view' | 'users.ban' | 'users.delete' | 'users.credentials' | 'audit.view' | 'billing.manage'
  | 'admins.manage' | 'content.manage';

export interface AdminJob {
  id: string;
  title: string;
  status: string;
  created_at: string;
  city?: string;
  description?: string;
  employment_type?: string;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_type?: string;
  employer?: { business_name?: string; city?: string } | null;
  /** Stable codes for why a draft waits (see adminHold in strings.moderation). */
  moderation_reasons?: string[];
  moderation_phrases?: string[];
  rejection_reason?: string | null;
  rejection_note?: string | null;
}

/** Preset reasons an admin can reject with; the person affected reads them in their own language. */
export type RejectionReason = 'docs_unclear' | 'details_mismatch' | 'looks_like_scam' | 'asks_for_money' | 'duplicate' | 'policy_violation';

/** Pages are capped at 50 by the API (CONTRACTS §4). */
export const ADMIN_PAGE_SIZE = 50;

export const adminKeys = {
  all: ['admin'] as const,
  me: ['admin', 'me'] as const,
  stats: ['admin', 'stats'] as const,
  jobs: (filters: { city?: string; status?: string; id?: string }) => ['admin', 'jobs', 'all', filters] as const,
};

export const unwrap = <T,>(response: { data: { data: T } }) => response.data.data;

export function useAdminMe() {
  return useQuery({
    queryKey: adminKeys.me,
    staleTime: 5 * 60_000,
    queryFn: async () => unwrap<{ role: string | null; permissions: AdminPermission[] }>(await api.get('/api/admin/me')),
  });
}

/** True when the admin's role grants `permission`. False while loading, so a button never flashes in. */
export function useCan(permission: AdminPermission): boolean {
  return useAdminMe().data?.permissions.includes(permission) ?? false;
}

export function useAdminStats() {
  return useQuery({ queryKey: adminKeys.stats, queryFn: async () => unwrap<AdminStats>(await api.get('/api/admin/dashboard')) });
}

/** All jobs, newest first, one page at a time. */
export function useAdminJobs(filters: { city?: string; status?: string; id?: string }) {
  return useInfiniteQuery({
    queryKey: adminKeys.jobs(filters),
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      unwrap<AdminJob[] | null>(
        await api.get('/api/admin/jobs/all', { params: { ...filters, page: pageParam, limit: ADMIN_PAGE_SIZE } })
      ) ?? [],
    getNextPageParam: (last, pages) => (last.length === ADMIN_PAGE_SIZE ? pages.length + 1 : undefined),
  });
}

export function useAdminMutation<V, R = unknown>(fn: (vars: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: adminKeys.all }),
  });
}

export type JobDecisionInput = { jobId: string; decision: 'approve' } | { jobId: string; decision: 'reject'; reasonCode: RejectionReason; note?: string };

/** A rejected job is stored as 'cancelled' with the reason (CONTRACTS §6 A12); a live job can be taken down the same way. */
export function useJobDecision() {
  return useAdminMutation((input: JobDecisionInput) =>
    input.decision === 'approve'
      ? api.put(`/api/admin/jobs/${input.jobId}/approve`)
      : api.put(`/api/admin/jobs/${input.jobId}/reject`, { reason_code: input.reasonCode, ...(input.note ? { note: input.note } : {}) })
  );
}

export function useSetBanned() {
  return useAdminMutation(({ userId, banned, reason }: { userId: string; banned: boolean; reason?: string }) =>
    api.put(`/api/admin/users/${userId}/${banned ? 'ban' : 'unban'}`, reason ? { reason } : undefined)
  );
}

export function useDeleteUser() {
  // The API soft-deletes and requires the target's id echoed back as an explicit confirmation.
  return useAdminMutation(({ userId, reason }: { userId: string; reason?: string }) =>
    api.delete(`/api/admin/users/${userId}`, { data: { confirm: userId, ...(reason ? { reason } : {}) } })
  );
}
