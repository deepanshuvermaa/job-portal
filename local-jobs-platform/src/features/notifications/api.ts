import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';

export interface AppNotification {
  id: string;
  type?: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
  /** App path the notification opens, set by the dispatcher. Older rows have none. */
  link?: string | null;
  /** Newer rows use `metadata`; older rows use `data` (CONTRACTS §6 A12). */
  metadata?: NotificationLinks | null;
  data?: NotificationLinks | null;
}

export interface NotificationLinks {
  job_id?: string;
  interview_id?: string;
  application_id?: string;
}

export const notificationLinks = (n: AppNotification): NotificationLinks => n.metadata ?? n.data ?? {};

export interface NotificationPreferences {
  whatsapp: boolean;
  push: boolean;
  sms_fallback: boolean;
  /** HH:MM in IST. Equal values mean no quiet hours. */
  quiet_start: string;
  quiet_end: string;
}

export const notificationKeys = { all: ['notifications'] as const, preferences: ['notifications', 'preferences'] as const };

export function useNotifications() {
  return useQuery({
    queryKey: notificationKeys.all,
    queryFn: async () => (await api.get('/api/notifications')).data.data as AppNotification[],
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.put(`/api/notifications/${id}/read`)).data.data,
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.put('/api/notifications/read-all')).data.data,
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

export function useNotificationPreferences() {
  return useQuery({
    queryKey: notificationKeys.preferences,
    queryFn: async () => (await api.get('/api/notifications/preferences')).data.data as NotificationPreferences,
  });
}

export function useSaveNotificationPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (prefs: NotificationPreferences) =>
      (await api.put('/api/notifications/preferences', prefs)).data.data as NotificationPreferences,
    onSuccess: (saved) => queryClient.setQueryData(notificationKeys.preferences, saved),
  });
}

export const registerPushToken = async (token: string) => (await api.post('/api/notifications/push-tokens', { token, platform: 'web' })).data.data;

/** `authToken` lets sign-out remove the device after the store has already let go of the session. */
export const removePushToken = async (token: string, authToken?: string) =>
  (await api.delete('/api/notifications/push-tokens', { data: { token }, headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined })).data.data;
