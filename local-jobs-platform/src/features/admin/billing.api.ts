import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { billingKeys } from '../payments/billingStatus';
import { adminKeys, unwrap } from './api';

export interface BillingSettings {
  employer_payments_enabled: boolean;
  worker_payments_enabled: boolean;
  free_active_job_limit: number;
}

export interface AdminBilling {
  settings: BillingSettings;
  readiness: { razorpay_keys: boolean; webhook_secret: boolean; mock: boolean };
  /** The job limit every verified employer has anyway, so a free limit below it changes nothing. */
  base_job_limit?: number;
  impact: { employers_total: number; employers_with_zero_credits: number; active_paid_subscriptions: number };
  updated_by_name: string | null;
  updated_at: string | null;
}

const key = [...adminKeys.all, 'billing'] as const;

export function useAdminBilling() {
  return useQuery({ queryKey: key, queryFn: async () => unwrap<AdminBilling>(await api.get('/api/admin/billing')) });
}

/** Saving also refreshes the public status, so the console admin sees the app the way users will. */
export function useUpdateBilling() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (changes: Partial<BillingSettings>) => unwrap<AdminBilling>(await api.put('/api/admin/billing', changes)),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      queryClient.invalidateQueries({ queryKey: billingKeys.status });
    },
  });
}
