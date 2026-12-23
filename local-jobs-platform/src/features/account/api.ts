import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { useAuthStore } from '../../store/authStore';

export interface ConsentStatus {
  current_version: string;
  accepted_version: string | null;
  accepted_at: string | null;
  whatsapp_opt_in: boolean;
  needs_reconsent: boolean;
}

const consentKey = ['account', 'consent'] as const;

/** Only signed-in workers and employers have consent to check; admins accept nothing. */
export function useConsent() {
  const role = useAuthStore((s) => (s.isAuthenticated ? s.user?.role : undefined));
  return useQuery({
    queryKey: consentKey,
    enabled: role === 'worker' || role === 'employer',
    queryFn: async () => (await api.get('/api/account/consent')).data.data as ConsentStatus,
  });
}

export function useAcceptConsent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { terms_version: string; whatsapp_opt_in?: boolean }) =>
      (await api.post('/api/account/consent', body)).data.data as ConsentStatus,
    onSuccess: (status) => queryClient.setQueryData(consentKey, status),
  });
}

/** Saves what the server sent as a file: the person's own data, as JSON. */
export async function downloadMyData(): Promise<void> {
  const { data } = await api.post('/api/account/export');
  const blob = new Blob([JSON.stringify(data.data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'localjobs-my-data.json';
  link.click();
  URL.revokeObjectURL(url);
}

export function useDeleteAccount() {
  return useMutation({ mutationFn: async () => (await api.post('/api/account/delete-request')).data.data });
}

export interface PasswordStatus {
  has_password: boolean;
  /** False after an OTP sign-in: that session may replace a forgotten password without quoting it. */
  needs_current_password: boolean;
}

const passwordKey = ['account', 'password'] as const;

/** Whether the signed-in person has a password, and whether changing it must quote the current one. */
export function usePasswordStatus() {
  return useQuery({
    queryKey: passwordKey,
    queryFn: async () => {
      const me = (await api.get('/api/auth/me')).data.data as PasswordStatus;
      return { has_password: me.has_password, needs_current_password: me.needs_current_password } satisfies PasswordStatus;
    },
  });
}

/** Sets or changes the password. Every other device is signed out; this one carries on with the fresh tokens. */
export function useSetPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { current_password?: string; new_password: string }) =>
      (await api.put('/api/auth/password', body)).data.data.tokens as { accessToken: string; refreshToken: string },
    onSuccess: (tokens) => {
      useAuthStore.getState().setToken(tokens.accessToken, tokens.refreshToken);
      void queryClient.invalidateQueries({ queryKey: passwordKey });
    },
  });
}
