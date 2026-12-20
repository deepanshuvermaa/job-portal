import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import type { ReportStatus } from '../../types';
import { usePagedList } from '../../shared/lib/paging';

/** The reasons the database accepts (reports.reason CHECK). */
export const REPORT_REASONS = ['fraud', 'spam', 'harassment', 'fake_profile', 'inappropriate_content', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** Reasons that make sense for a job posting; a person can be reported for any of them. */
export const JOB_REPORT_REASONS: ReportReason[] = ['fraud', 'spam', 'inappropriate_content', 'other'];

export interface CreateReportData {
  reported_user_id?: string;
  reported_job_id?: string;
  reason: ReportReason;
  description: string;
}

export interface Report {
  id: string;
  status: ReportStatus;
  reason: ReportReason;
  description: string;
  created_at: string;
  resolved_at?: string | null;
  admin_notes?: string | null;
  reported_job_id?: string | null;
  reported_user_id?: string | null;
  /** Who and what the admin console shows on a report card. */
  reporter?: ReportParty | null;
  reported_user?: ReportParty | null;
  reported_job?: { id: string; title: string | null; city: string | null; status: string | null } | null;
}

export interface ReportParty {
  id: string | null;
  name: string | null;
  phone: string | null;
  role: string | null;
}

/** A repeat of an open report comes back as that report, flagged, instead of a second one. */
export type CreatedReport = Report & { already_reported: boolean };

export const reportKeys = {
  mine: ['reports', 'mine'] as const,
  admin: (status: string) => ['reports', 'admin', status] as const,
};

export function useCreateReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateReportData) => (await api.post('/api/reports', payload)).data.data as CreatedReport,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: reportKeys.mine }),
  });
}

/** The user's own reports, newest first, 50 a page. */
export function useMyReports() {
  return usePagedList<Report>(reportKeys.mine, '/api/reports/my', 50);
}

export function useAdminReports(status: string) {
  return useQuery({
    queryKey: reportKeys.admin(status),
    queryFn: async () => ((await api.get('/api/admin/reports', { params: { status, limit: 50 } })).data.data ?? []) as Report[],
  });
}

export interface UpdateReportInput {
  reportId: string;
  status: ReportStatus;
  notes?: string;
  /** `take_down_job` rejects the reported job in the same step; needs the jobs.moderate permission. */
  takeDownReason?: 'looks_like_scam' | 'policy_violation';
}

export function useUpdateReportStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ reportId, status, notes, takeDownReason }: UpdateReportInput) =>
      (
        await api.put(`/api/admin/reports/${reportId}`, {
          status,
          admin_notes: notes,
          ...(takeDownReason ? { action: 'take_down_job', reason_code: takeDownReason } : {}),
        })
      ).data.data,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['reports'] }),
  });
}
