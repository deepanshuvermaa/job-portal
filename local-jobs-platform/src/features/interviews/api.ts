import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { paymentKeys } from '../payments/api';
import { unlockKeys } from '../unlocks/api';

export type InterviewType = 'in-person' | 'video' | 'call';
export type InterviewStatus = 'scheduled' | 'completed' | 'cancelled' | 'no-show';
export type InterviewResponse = 'pending' | 'accepted' | 'declined' | 'reschedule_requested';

export interface Interview {
  id: string;
  application_id: string;
  worker_id?: string;
  job_id: string;
  interview_type: InterviewType;
  scheduled_at: string;
  duration_minutes: number;
  location?: string | null;
  notes?: string | null;
  meeting_link?: string | null;
  status: InterviewStatus;
  worker_response: InterviewResponse;
  reschedule_note?: string | null;
  job?: { id: string; title: string; city?: string } | null;
  worker?: { full_name: string; city?: string; photo_url?: string } | null;
  employer?: { business_name: string; city?: string } | null;
}

export interface ScheduleInterviewInput {
  application_id: string;
  interview_type: InterviewType;
  scheduled_at: string;
  duration_minutes: number;
  location?: string;
  notes?: string;
}

export const interviewKeys = {
  mine: ['interviews', 'my'] as const,
};

export function useMyInterviews() {
  return useQuery({
    queryKey: interviewKeys.mine,
    queryFn: async () => (await api.get('/api/interviews/my')).data.data as Interview[],
  });
}

/** Spends one credit server-side unless the worker is already unlocked; a 402 INSUFFICIENT_CREDITS comes back as the mutation error. */
export function useScheduleInterview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: ScheduleInterviewInput) =>
      (await api.post('/api/interviews/schedule', input)).data.data as Interview,
    // The scheduler shows every failure inline (out of credits, or the error block), so no toast as well.
    meta: { silent: true },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: interviewKeys.mine });
      queryClient.invalidateQueries({ queryKey: paymentKeys.credits });
      queryClient.invalidateQueries({ queryKey: paymentKeys.ledger });
      // Booking shares the worker's contact for good, so the phone must show as unlocked.
      queryClient.invalidateQueries({ queryKey: unlockKeys.all });
      queryClient.invalidateQueries({ queryKey: ['applications'] });
    },
  });
}

/** The employer closes an interview. Cancelling returns nothing now that booking unlocks the contact. */
export function useUpdateInterviewStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'completed' | 'cancelled' }) =>
      (await api.put(`/api/interviews/${id}/status`, { status })).data.data,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: interviewKeys.mine });
      queryClient.invalidateQueries({ queryKey: paymentKeys.credits });
    },
  });
}

/** Why no credit came back, when none did. */
export type RefundSkipped = 'monthly_limit' | 'nothing_paid' | 'already_refunded' | null;
export interface NoShowOutcome {
  refunded: boolean;
  refund_skipped: RefundSkipped;
}

/** The worker did not come: the credit comes back once per worker, within 48 hours of the slot, up to 2 a month. */
export function useReportNoShow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.post(`/api/interviews/${id}/no-show`)).data.data as NoShowOutcome,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: interviewKeys.mine });
      queryClient.invalidateQueries({ queryKey: paymentKeys.credits });
    },
  });
}

/** The worker answers the invitation. */
export function useRespondToInterview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, response, note }: { id: string; response: Exclude<InterviewResponse, 'pending'>; note?: string }) =>
      (await api.post(`/api/interviews/${id}/respond`, { response, note })).data.data,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: interviewKeys.mine });
      queryClient.invalidateQueries({ queryKey: ['applications'] });
    },
  });
}
