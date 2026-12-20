import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';

/** GET /api/billing/status: which parts of the platform charge money right now (CONTRACTS A26). */
export interface BillingStatus {
  employer_payments: boolean;
  worker_payments: boolean;
  free_active_job_limit: number;
}

export const billingKeys = { status: ['billing', 'status'] as const };

/**
 * The one place the app learns whether employers pay. While it loads, or fails with nothing cached, the answer
 * is unknown and neither side is claimed: `employerPays` and `employerFree` are both false, so screens show no
 * prices, balances or "free" promises until the server says which (m1). Paid-only UI keys on `employerPays`,
 * free-only UI on `employerFree`. The server enforces the switch either way.
 */
export function useBillingStatus() {
  const status = useQuery({
    queryKey: billingKeys.status,
    queryFn: async () => (await api.get('/api/billing/status')).data.data as BillingStatus,
    staleTime: 30_000,
    retry: 1,
  });
  // An answer without a boolean employer_payments (an empty body, a proxy's error page) is as unknown as no answer.
  const data = status.data && typeof status.data.employer_payments === 'boolean' ? status.data : undefined;
  return {
    known: data !== undefined,
    employerPays: data?.employer_payments === true,
    employerFree: data?.employer_payments === false,
    workerPays: data?.worker_payments === true,
    freeJobLimit: typeof data?.free_active_job_limit === 'number' ? data.free_active_job_limit : 10,
  };
}
