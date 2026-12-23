import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { adminKeys, unwrap, useAdminMutation } from './api';

export const ADMIN_ROLES = ['super_admin', 'moderator', 'support'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export interface TeamMember {
  id: string;
  phone: string;
  email: string | null;
  is_active: boolean | null;
  created_at: string | null;
  /** Null: the account can sign in to the console but do nothing. */
  role: AdminRole | null;
  role_since: string | null;
}

/** The admin team (owner only, `admins.manage`). */
export function useTeam() {
  return useQuery({ queryKey: [...adminKeys.all, 'team'] as const, queryFn: async () => unwrap<TeamMember[]>(await api.get('/api/admin/team')) });
}

export function useTeamActions() {
  return {
    add: useAdminMutation(({ phone, role }: { phone: string; role: AdminRole }) => api.post('/api/admin/team', { phone, role })),
    change: useAdminMutation(({ userId, role }: { userId: string; role: AdminRole }) => api.put(`/api/admin/team/${userId}`, { role })),
    remove: useAdminMutation(({ userId }: { userId: string }) => api.delete(`/api/admin/team/${userId}`)),
  };
}

/** The employer an admin posts for (assisted posting): found by phone, or opened with these details. */
export interface AssistedEmployer {
  phone: string;
  contact_person: string;
  business_name: string;
  email?: string;
  city: string;
  locality?: string;
  /** A temporary password for them to sign in with; they pick their own at the first sign-in. */
  password?: string;
}

export interface AssistedJobResult {
  job: { id: string; title: string };
  employer: { id: string; created: boolean; password_set: boolean };
}

export function usePostJobForEmployer() {
  return useAdminMutation(async (body: { employer: AssistedEmployer; job: Record<string, unknown>; consent: true }) =>
    unwrap<AssistedJobResult>(await api.post('/api/admin/jobs', body)),
  );
}
