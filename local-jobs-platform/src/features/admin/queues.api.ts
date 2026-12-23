import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { ADMIN_PAGE_SIZE, adminKeys, unwrap, useAdminMutation, type RejectionReason } from './api';

export const QUEUES = ['employer_verification', 'worker_id_check', 'flagged_jobs', 'reports'] as const;
export type QueueName = (typeof QUEUES)[number];
export type Sla = 'ok' | 'amber' | 'red';

interface QueueItemBase {
  id: string;
  queued_at: string;
  age_hours: number;
  sla: Sla;
}

export interface EmployerQueueItem extends QueueItemBase {
  user_id: string;
  business_name: string;
  business_type: string | null;
  city: string | null;
  state: string | null;
  phone: string;
  gst_number: string | null;
  pan_number: string | null;
  gst_certificate_url: string | null;
  business_license_url: string | null;
  pan_card_url: string | null;
  is_reverification: boolean;
}

export interface WorkerQueueItem extends QueueItemBase {
  user_id: string;
  full_name: string;
  city: string | null;
  state: string | null;
  phone: string;
  aadhaar_last4: string | null;
  /** The name the automatic check read from the ID, to compare with `full_name`. */
  aadhaar_name: string | null;
  /** Why the automatic check left it here: `name_mismatch`, `duplicate`, `unreadable`; `passed` or null (no result yet) otherwise. */
  id_check: string | null;
  ocr_verified: boolean | null;
  photo_url: string | null;
  aadhaar_front_url: string | null;
  aadhaar_back_url: string | null;
  resume_url: string | null;
}

export interface JobQueueItem extends QueueItemBase {
  employer_id: string | null;
  /** `open` for a live job awaiting a look (post-moderation); `draft` only for a legacy job that never went live. */
  status: string;
  title: string;
  description: string;
  city: string;
  business_name: string | null;
  employer_verification: string | null;
  /** Why the job waits: stable codes and the scam wording that matched. */
  moderation_reasons: string[];
  moderation_phrases: string[];
}

export interface ReportQueueItem extends QueueItemBase {
  reason: string;
  description: string;
  status: string;
  reported_user_id: string | null;
  reported_job_id: string | null;
  reported_job_title: string | null;
  reported_job_status: string | null;
  reported_user_name: string | null;
  reporter_name: string | null;
  reporter_phone: string | null;
}

export interface QueueItemMap {
  employer_verification: EmployerQueueItem;
  worker_id_check: WorkerQueueItem;
  flagged_jobs: JobQueueItem;
  reports: ReportQueueItem;
}

export type QueueSummary = Record<QueueName, { total: number; age_hours: number; sla: Sla }>;

export const queueKeys = {
  summary: [...adminKeys.all, 'queues'] as const,
  list: (queue: QueueName) => [...adminKeys.all, 'queue', queue] as const,
};

export function useQueueSummary() {
  return useQuery({ queryKey: queueKeys.summary, queryFn: async () => unwrap<QueueSummary>(await api.get('/api/admin/queues')) });
}

/** One queue, oldest first, a page at a time. */
export function useQueue<Q extends QueueName>(queue: Q) {
  return useInfiniteQuery({
    queryKey: queueKeys.list(queue),
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      unwrap<QueueItemMap[Q][]>(await api.get(`/api/admin/queues/${queue}`, { params: { page: pageParam, limit: ADMIN_PAGE_SIZE } })),
    getNextPageParam: (last, pages) => (last.length === ADMIN_PAGE_SIZE ? pages.length + 1 : undefined),
  });
}

export interface BulkDecision {
  decision: 'approve' | 'reject';
  ids: string[];
  /** A preset (REJECTION_REASONS) the person reads in their language; `reason` is the admin's own note. */
  reason_code?: RejectionReason;
  reason?: string;
}

export function useDecideQueue(queue: QueueName) {
  return useAdminMutation(
    async (body: BulkDecision) => unwrap<{ decided: string[]; skipped: string[]; blocked: string[] }>(await api.post(`/api/admin/queues/${queue}/decisions`, body))
  );
}

/** The label a screen reader and the select checkbox use for one item. */
export function itemName(queue: QueueName, item: QueueItemMap[QueueName]): string {
  if (queue === 'employer_verification') return (item as QueueItemMap['employer_verification']).business_name;
  if (queue === 'worker_id_check') return (item as QueueItemMap['worker_id_check']).full_name;
  if (queue === 'flagged_jobs') return (item as QueueItemMap['flagged_jobs']).title;
  return (item as QueueItemMap['reports']).reason;
}
