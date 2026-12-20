import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { paymentKeys } from '../payments/api';

export interface UnlockResult {
  unlock_id: string;
  already: boolean;
}

export interface UnlockedContact {
  phone: string;
  whatsapp_url: string;
}

export const unlockKeys = {
  all: ['unlocks'] as const,
  contact: (workerId: string) => ['unlocks', 'contact', workerId] as const,
};

/** Ids of the workers this employer has unlocked, so a list does not ask once per card. */
export function useUnlockedWorkerIds() {
  return useQuery({
    queryKey: unlockKeys.all,
    queryFn: async () => new Set((await api.get('/api/unlocks')).data.data.worker_ids as string[]),
  });
}

/** The number and WhatsApp link; the server answers 403 until the contact is unlocked. */
export function useUnlockedContact(workerId: string, enabled: boolean) {
  return useQuery({
    queryKey: unlockKeys.contact(workerId),
    queryFn: async () => (await api.get(`/api/unlocks/${workerId}`)).data.data as UnlockedContact,
    enabled,
    retry: false,
  });
}

/** One credit, once per worker: asking again is free, so a double tap cannot charge twice. */
export function useUnlockContact() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { workerId: string; applicationId?: string | null }) =>
      (await api.post('/api/unlocks', { worker_id: input.workerId, application_id: input.applicationId ?? null })).data.data as UnlockResult,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: unlockKeys.all });
      queryClient.invalidateQueries({ queryKey: paymentKeys.credits });
      queryClient.invalidateQueries({ queryKey: paymentKeys.ledger });
    },
  });
}
