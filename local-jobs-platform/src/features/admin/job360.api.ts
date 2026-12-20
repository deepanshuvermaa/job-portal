import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { adminKeys, unwrap, useAdminMutation, type RejectionReason } from './api';

export interface Job360Job {
  id: string;
  employer_id: string | null;
  title: string;
  description: string;
  status: string;
  city: string;
  state: string | null;
  employment_type: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_type: string | null;
  vacancies: number | null;
  required_skills: string[] | null;
  contact_phone: string | null;
  contact_email: string | null;
  contact_person: string | null;
  created_at: string;
  approved_at: string | null;
  moderation_reasons: string[] | null;
  moderation_phrases: string[] | null;
  rejection_reason: string | null;
  rejection_note: string | null;
  rejected_at: string | null;
  business_name: string | null;
  employer_city: string | null;
  employer_verification: string | null;
  employer_banned_at: string | null;
  employer_in_good_standing: boolean;
}

export interface Job360 {
  job: Job360Job;
  history: { id: string; action: string; details: Record<string, unknown> | null; created_at: string; actor_name: string | null }[];
  applications: { id: string; worker_id: string | null; worker_name: string | null; worker_city: string | null; status: string; closed_reason: string | null; created_at: string }[];
  interviews: { id: string; worker_id: string; worker_name: string | null; scheduled_at: string; interview_type: string; status: string; worker_response: string | null }[];
  invites: { id: string; worker_id: string; worker_name: string | null; score: number; created_at: string }[];
  matches: {
    suggested: { worker_id: string; worker_name: string | null; worker_city: string | null; score: number; tier: string; distance_km: number | null }[];
    hidden: { worker_id: string; worker_name: string | null; reason_code: string; note: string | null; created_at: string }[];
  };
  reports: { id: string; reason: string; description: string | null; status: string; created_at: string; reporter_name: string | null }[];
}

export const job360Key = (jobId: string) => [...adminKeys.all, 'job360', jobId] as const;

export function useJob360(jobId: string) {
  return useQuery({ queryKey: job360Key(jobId), queryFn: async () => unwrap<Job360>(await api.get(`/api/admin/jobs/${jobId}/360`)) });
}

/** What an action that takes something away carries: a preset the affected person reads in their language, and an optional note. */
export interface Why {
  code: RejectionReason;
  note?: string;
}
const reasonBody = (why: Why) => ({ reason_code: why.code, ...(why.note ? { note: why.note } : {}) });

export type EditJobFields = Partial<{
  title: string;
  description: string;
  salary_min: number | null;
  salary_max: number | null;
  contact_phone: string | null;
  contact_email: string | null;
  contact_person: string | null;
}>;

export type Job360Action =
  | { kind: 'close'; jobId: string; why: Why }
  | { kind: 'fill' | 'reopen' | 'restore'; jobId: string }
  | { kind: 'edit'; jobId: string; fields: EditJobFields; reason: string }
  | { kind: 'closeApplication'; applicationId: string; why: Why }
  | { kind: 'reopenApplication'; applicationId: string }
  | { kind: 'cancelInterview'; interviewId: string; why: Why }
  | { kind: 'revokeInvite'; inviteId: string; why: Why }
  | { kind: 'hideMatch'; jobId: string; workerId: string; why: Why }
  | { kind: 'showMatch'; jobId: string; workerId: string };

function send(action: Job360Action) {
  switch (action.kind) {
    case 'close': return api.put(`/api/admin/jobs/${action.jobId}/close`, reasonBody(action.why));
    case 'fill': return api.put(`/api/admin/jobs/${action.jobId}/fill`, {});
    case 'reopen': return api.put(`/api/admin/jobs/${action.jobId}/reopen`, {});
    case 'restore': return api.put(`/api/admin/jobs/${action.jobId}/restore`, {});
    case 'edit': return api.put(`/api/admin/jobs/${action.jobId}/edit`, { ...action.fields, reason: action.reason });
    case 'closeApplication': return api.put(`/api/admin/applications/${action.applicationId}/close`, reasonBody(action.why));
    case 'reopenApplication': return api.put(`/api/admin/applications/${action.applicationId}/reopen`, {});
    case 'cancelInterview': return api.put(`/api/admin/interviews/${action.interviewId}/cancel`, reasonBody(action.why));
    case 'revokeInvite': return api.delete(`/api/admin/invites/${action.inviteId}`, { data: reasonBody(action.why) });
    case 'hideMatch': return api.put(`/api/admin/jobs/${action.jobId}/matches/exclude`, { worker_id: action.workerId, ...reasonBody(action.why) });
    case 'showMatch': return api.delete(`/api/admin/jobs/${action.jobId}/matches/${action.workerId}`);
  }
}

export const useJob360Action = () => useAdminMutation(async (action: Job360Action) => send(action));
