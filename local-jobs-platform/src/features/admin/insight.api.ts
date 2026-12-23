import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { ADMIN_PAGE_SIZE, adminKeys, unwrap } from './api';

export interface UserHit {
  id: string;
  phone: string;
  role: string;
  is_active: boolean | null;
  deleted_at: string | null;
  created_at: string | null;
  name: string | null;
}

/** What an admin sees about one worker or employer: the profile, everything attached to it, and what was done about it. */
export interface User360 {
  account: {
    id: string;
    phone: string;
    email: string | null;
    role: string;
    is_active: boolean | null;
    is_verified: boolean | null;
    language: string | null;
    created_at: string | null;
    deleted_at: string | null;
    deleted_by: string | null;
    banned_at: string | null;
    deletion_requested_at: string | null;
    anonymised_at: string | null;
    terms_version: string | null;
    terms_accepted_at: string | null;
    whatsapp_opt_in: boolean;
    whatsapp_opt_in_at: string | null;
    admin_role: string | null;
    sign_in: { state: 'active' | 'banned' | 'grace' | 'removed_by_admin' | 'erased'; restore_until: string | null };
  };
  profile: UserProfile360 | null;
  activity_kind: 'jobs' | 'applications';
  activity: { id: string; job_id?: string; title?: string | null; job_title?: string | null; status: string; city?: string; created_at: string | null }[];
  payments: { id: string; amount: number; credits: number; plan: string | null; status: string; created_at: string | null }[];
  ledger: { id: string; delta: number; balance_after: number; reason: string; created_at: string }[];
  unlocks: Unlock360[];
  reports: {
    id: string;
    reason: string;
    status: string;
    reporter_id: string | null;
    reported_user_id: string | null;
    reported_job_id: string | null;
    reported_job_title: string | null;
    reporter_name: string | null;
    reported_name: string | null;
    created_at: string | null;
  }[];
  audit: { id: string; admin_id: string | null; action: string; created_at: string; details?: AuditEntry['details'] }[];
  interviews: { id: string; job_id: string | null; job_title: string | null; scheduled_at: string; status: string; other_id: string; other_name: string }[];
  invites: { id: string; job_id: string; job_title: string | null; created_at: string; other_id: string; other_name: string }[];
  reviews: Review360[];
  notes: { id: string; note: string; created_at: string; admin_phone: string | null }[];
  verification_history: { id: string; action: string; created_at: string; details: AuditEntry['details'] }[];
}

/** Worker and employer fields share one shape: whatever the other kind lacks is absent. */
export interface UserProfile360 {
  user_id: string;
  full_name?: string;
  business_name?: string;
  business_type?: string | null;
  gender?: string | null;
  date_of_birth?: string | null;
  address: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  contact_phone: string | null;
  contact_person?: string | null;
  bio?: string | null;
  description?: string | null;
  skills?: string[] | null;
  languages?: string[] | null;
  experience_years?: number | null;
  shift?: string | null;
  minimum_salary?: number | null;
  joining_days?: string | null;
  gst_number?: string | null;
  pan_number?: string | null;
  aadhaar_last4?: string | null;
  aadhaar_name?: string | null;
  verification_status: string;
  rejection_code: string | null;
  rejection_reason: string | null;
  verified_at: string | null;
  average_rating: number | null;
  total_ratings: number | null;
  total_hires: number | null;
  posting_suspended_at?: string | null;
  photo_url?: string | null;
  profile_photo_url?: string | null;
  company_logo_url?: string | null;
  voice_intro_url?: string | null;
  aadhaar_front_url?: string | null;
  aadhaar_back_url?: string | null;
  resume_url?: string | null;
  gst_certificate_url?: string | null;
  business_license_url?: string | null;
  pan_card_url?: string | null;
  visiting_card_url?: string | null;
}

export interface Unlock360 {
  id: string;
  employer_id: string;
  worker_id: string;
  employer_name: string;
  worker_name: string;
  credits_spent: number;
  paid: boolean;
  created_at: string;
  revoked_at: string | null;
}

export interface Review360 {
  id: string;
  reviewer_id: string | null;
  reviewee_id: string | null;
  reviewer_name: string | null;
  reviewee_name: string | null;
  rating: number;
  comment: string | null;
  job_title: string | null;
  hidden: boolean;
  created_at: string | null;
}

/** What to call this person: their name, else the phone they signed up with. */
export const nameOf = (data: User360) => data.profile?.full_name ?? data.profile?.business_name ?? data.account.phone;

export interface AuditEntry {
  id: string;
  admin_id: string | null;
  admin_phone: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  /** Joined names, so the log reads as people and jobs; the ids stay as secondary text. */
  actor_name: string | null;
  target_name: string | null;
  details: { reason?: string | null; note?: string | null; reason_code?: string | null; from?: unknown; to?: unknown } | null;
  created_at: string;
}

/** Under two characters the server refuses the search, so it is not sent. */
export const MIN_SEARCH_LENGTH = 2;

export type UserRoleFilter = 'worker' | 'employer' | 'admin';

/** Everyone, newest first, when there is no search term; a term of one character is too broad to send. */
export function useUserSearch(term: string, includeDeleted: boolean, role?: UserRoleFilter) {
  return useInfiniteQuery({
    queryKey: [...adminKeys.all, 'users', term, includeDeleted, role ?? 'all'] as const,
    enabled: term.length === 0 || term.length >= MIN_SEARCH_LENGTH,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => unwrap<UserHit[]>(await api.get('/api/admin/users', { params: { q: term || undefined, include_deleted: includeDeleted || undefined, role, page: pageParam, limit: ADMIN_PAGE_SIZE } })),
    getNextPageParam: (last, pages) => (last.length === ADMIN_PAGE_SIZE ? pages.length + 1 : undefined),
  });
}

export function useUser360(userId: string) {
  return useQuery({
    queryKey: [...adminKeys.all, 'user360', userId] as const,
    queryFn: async () => unwrap<User360>(await api.get(`/api/admin/users/${userId}/360`)),
  });
}

export function useAuditLog(filters: { action?: string; target_id?: string }) {
  return useInfiniteQuery({
    queryKey: [...adminKeys.all, 'audit', filters] as const,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      unwrap<AuditEntry[]>(await api.get('/api/admin/audit-logs', { params: { ...filters, page: pageParam, limit: ADMIN_PAGE_SIZE } })),
    getNextPageParam: (last, pages) => (last.length === ADMIN_PAGE_SIZE ? pages.length + 1 : undefined),
  });
}
