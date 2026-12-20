import { keepPreviousData, useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { openCheckout } from './checkout';

export interface CreditPack {
  id: string;
  credits: number;
  price: number;
  per_credit: number;
}

export interface Plan {
  id: string;
  name: string;
  price: number;
  credits_per_month: number;
  max_active_jobs: number;
  features: string[];
}

export interface CreditTransaction {
  id: string;
  created_at: string;
  credits: number;
  amount: number;
  status: string;
  plan?: string | null;
}

export interface CreditsSummary {
  credits_remaining: number;
  credits_used: number;
  transactions: CreditTransaction[];
}

export interface MySubscription {
  plan: string;
  status: string;
  is_free?: boolean;
  expires_at?: string | null;
}

interface CreateOrderResponse {
  orderId: string;
  key: string;
}

/** One shape for packs and plans (CONTRACTS §6 A16); a repeat call returns 0 and null. */
interface VerifyResponse {
  credits_added: number;
  plan: string | null;
}

/** What is being bought: a credit pack or a paid plan (CONTRACTS §4, §6 A1/A2). */
export type Purchase = { kind: 'pack'; pack: CreditPack } | { kind: 'plan'; plan: Plan };

export interface LedgerEntry {
  id: string;
  delta: number;
  balance_after: number;
  reason: string;
  created_at: string;
}

export interface Invoice {
  id: string;
  invoice_no: string;
  plan: string | null;
  credits: number;
  total_paise: number;
  issued_at: string;
  pdf_ready: boolean;
}

interface Page<T> {
  rows: T[];
  total: number;
}

export const paymentKeys = {
  credits: ['payments', 'credits'] as const,
  ledger: ['payments', 'ledger'] as const,
  invoices: ['payments', 'invoices'] as const,
  packs: ['payments', 'packs'] as const,
  plans: ['subscriptions', 'plans'] as const,
  mySubscription: ['subscriptions', 'my'] as const,
};

export function useCredits(enabled = true) {
  return useQuery({
    queryKey: paymentKeys.credits,
    enabled,
    queryFn: async () => (await api.get('/api/payments/credits')).data.data as CreditsSummary,
  });
}

/** The pack with the lowest price per credit, to badge as best value. */
export const cheapestPerCredit = (packs: CreditPack[]) =>
  packs.length > 1 ? packs.reduce((best, p) => (p.per_credit < best.per_credit ? p : best)).id : null;

export const HISTORY_PAGE_SIZE = 10;

async function getPage<T>(url: string, page: number): Promise<Page<T>> {
  const { data } = await api.get(url, { params: { page, limit: HISTORY_PAGE_SIZE } });
  return { rows: data.data as T[], total: data.pagination.total as number };
}

/** Every credit change: purchases, unlocks, interviews, refunds and free grants. */
export function useLedger(page: number) {
  return useQuery({
    queryKey: [...paymentKeys.ledger, page],
    queryFn: () => getPage<LedgerEntry>('/api/payments/ledger', page),
    placeholderData: keepPreviousData,
  });
}

export function useInvoices(page: number) {
  return useQuery({
    queryKey: [...paymentKeys.invoices, page],
    queryFn: () => getPage<Invoice>('/api/payments/invoices', page),
    placeholderData: keepPreviousData,
  });
}

/** A stored copy comes back as a signed link to open; otherwise the server sends the PDF itself. */
export function useDownloadInvoice() {
  return useMutation({
    mutationFn: async (invoice: Pick<Invoice, 'id' | 'invoice_no'>) => {
      const { data } = await api.get<Blob>(`/api/payments/invoices/${invoice.id}/pdf`, { responseType: 'blob' });
      if (data.type.includes('json')) {
        window.open(JSON.parse(await data.text()).data.url as string, '_blank', 'noopener');
        return;
      }
      const href = URL.createObjectURL(data);
      const link = Object.assign(document.createElement('a'), { href, download: `${invoice.invoice_no.replace(/\//g, '-')}.pdf` });
      link.click();
      URL.revokeObjectURL(href);
    },
  });
}

export function useCreditPacks() {
  return useQuery({
    queryKey: paymentKeys.packs,
    queryFn: async () => (await api.get('/api/payments/packs')).data.data as CreditPack[],
    staleTime: 10 * 60_000,
  });
}

export function usePlans() {
  return useQuery({
    queryKey: paymentKeys.plans,
    queryFn: async () => (await api.get('/api/subscriptions/plans')).data.data as Plan[],
    staleTime: 10 * 60_000,
  });
}

export function useMySubscription() {
  return useQuery({
    queryKey: paymentKeys.mySubscription,
    queryFn: async () => (await api.get('/api/subscriptions/my')).data.data as MySubscription,
  });
}

const PURCHASE_KEY = ['payments', 'purchase'] as const;

/**
 * A second tap lands before React has re-rendered the first tap's loading state, and every pay button
 * has its own mutation instance. Only a flag outside React stops both from creating an order.
 */
let purchaseInFlight = false;

/**
 * Server-priced checkout: create-order → Razorpay → verify. The client never sends an amount.
 * Resolves with the credits added (0 when the payment had already been applied). `busy` is true while
 * any purchase on the page is running, so every pay button can lock, not only the one tapped.
 */
export function usePurchase() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: PURCHASE_KEY,
    mutationFn: async ({ purchase, description }: { purchase: Purchase; description: string }) => {
      const body = purchase.kind === 'pack' ? { pack_id: purchase.pack.id } : { plan: purchase.plan.id };
      const order = (await api.post('/api/payments/create-order', body)).data.data as CreateOrderResponse;
      const signed = await openCheckout({ key: order.key, orderId: order.orderId, description });
      return (await api.post('/api/payments/verify', signed)).data.data as VerifyResponse;
    },
    onSettled: () => {
      purchaseInFlight = false;
      queryClient.invalidateQueries({ queryKey: paymentKeys.credits });
      queryClient.invalidateQueries({ queryKey: paymentKeys.ledger });
      queryClient.invalidateQueries({ queryKey: paymentKeys.invoices });
      queryClient.invalidateQueries({ queryKey: paymentKeys.mySubscription });
    },
  });
  const busy = useIsMutating({ mutationKey: PURCHASE_KEY }) > 0;
  const mutate: typeof mutation.mutate = (variables, options) => {
    if (purchaseInFlight) return;
    purchaseInFlight = true;
    mutation.mutate(variables, options);
  };
  return { ...mutation, mutate, busy };
}

/** The free plan needs no payment (CONTRACTS §6 A2: /subscriptions/subscribe is free-plan only). */
export function useActivateFreePlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post('/api/subscriptions/subscribe', { plan: 'free' })).data.data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: paymentKeys.credits });
      queryClient.invalidateQueries({ queryKey: paymentKeys.mySubscription });
    },
  });
}
