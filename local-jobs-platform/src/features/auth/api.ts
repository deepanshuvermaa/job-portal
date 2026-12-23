import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { getEmployerProfile, getWorkerProfile } from '../../services/profiles';
import type { User } from '../../types';

/** The only module of the auth feature that talks to the API client (ARCHITECTURE §3). */

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

/** `POST /api/firebase-auth/verify` (CONTRACTS §4). */
export interface VerifyResult {
  isNewUser: boolean;
  phone?: string;
  user?: User;
  tokens?: AuthTokens;
  /** The phone belonged to an account in its 30-day deletion grace period; signing in cancelled the deletion. */
  accountRestored?: boolean;
}

export interface SessionResult {
  user: User;
  tokens: AuthTokens;
  accountRestored?: boolean;
}

/** DPDP consent record (CONTRACTS §6 A11). The server stamps the time; we never send one. */
export interface ConsentFields {
  terms_accepted: true;
  terms_version: string;
  whatsapp_opt_in: boolean;
}

export const TERMS_VERSION = '2026-12-draft';

export interface WorkerRegistration extends ConsentFields {
  firebaseToken: string;
  full_name: string;
  city: string;
  skills?: string[];
  preferred_locations?: string[];
}

export interface EmployerRegistration extends ConsentFields {
  firebaseToken: string;
  business_name: string;
  city: string;
  business_type?: 'individual' | 'company' | 'contractor' | 'other';
  industry?: string;
}

export async function verifyFirebaseLogin(firebaseToken: string): Promise<VerifyResult> {
  const { data } = await api.post('/api/firebase-auth/verify', { firebaseToken });
  return data.data as VerifyResult;
}

export async function registerWorker(payload: WorkerRegistration): Promise<SessionResult> {
  const { data } = await api.post('/api/firebase-auth/register/worker', payload);
  return data.data as SessionResult;
}

export async function registerEmployer(payload: EmployerRegistration): Promise<SessionResult> {
  const { data } = await api.post('/api/firebase-auth/register/employer', payload);
  return data.data as SessionResult;
}

/** `POST /api/auth/password/login`: a second way in beside OTP, for people given a password or who set one. */
export interface PasswordLoginResult extends SessionResult {
  /** A password someone else (an admin) set: the person picks their own before anything else. */
  mustChangePassword: boolean;
}

export async function passwordLogin(phone: string, password: string): Promise<PasswordLoginResult> {
  const { data } = await api.post('/api/auth/password/login', { phone, password });
  return data.data as PasswordLoginResult;
}

/**
 * Swaps an admin-set password for the person's own before the session is stored, using the access token the
 * password sign-in returned. The server signs out every other session and answers with fresh tokens.
 */
export async function chooseOwnPassword(accessToken: string, currentPassword: string, newPassword: string): Promise<AuthTokens> {
  const { data } = await api.put(
    '/api/auth/password',
    { current_password: currentPassword, new_password: newPassword },
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return data.data.tokens as AuthTokens;
}

export async function loadCurrentUser(): Promise<User> {
  const { data } = await api.get('/api/auth/me');
  return data.data as User;
}

const DESKTOP_QUERY = '(min-width: 1024px)';
/** A late or tiny number hurts trust more than no number: show proof only if it is quick and real. */
export const STATS_DEADLINE_MS = 1500;
export const MIN_OPEN_JOBS_TO_SHOW = 25;

async function fetchStatsWithin(ms: number): Promise<{ jobs?: number }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('stats too slow')), ms);
  });
  try {
    const { data } = await Promise.race([api.get('/api/public/stats', { timeout: ms }), deadline]);
    return data.data as { jobs?: number };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Open-jobs count, or null when it should not be shown (failed, slower than 1.5 s, or under 25 jobs).
 * The login screen's brand panel asks only on desktop (`desktopOnly`); the landing page asks on every screen.
 */
export function useOpenJobsCount({ desktopOnly = true }: { desktopOnly?: boolean } = {}) {
  const [isDesktop] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(DESKTOP_QUERY).matches);
  return useQuery({
    queryKey: ['public', 'stats'],
    queryFn: () => fetchStatsWithin(STATS_DEADLINE_MS),
    enabled: isDesktop || !desktopOnly,
    staleTime: 10 * 60 * 1000,
    retry: false,
    select: (stats) => {
      const n = Number(stats?.jobs);
      return Number.isFinite(n) && n >= MIN_OPEN_JOBS_TO_SHOW ? n : null;
    },
  });
}

export type VerificationStatus = 'pending' | 'approved' | 'rejected';

export interface VerificationInfo {
  status: VerificationStatus;
  rejectionReason: string | null;
}

function toVerificationInfo(profile: unknown): VerificationInfo {
  const p = (profile ?? {}) as { verification_status?: unknown; rejection_reason?: unknown };
  const raw = p.verification_status;
  // Legacy rows may still say 'verified' until the CONTRACTS §2 migration runs.
  const status: VerificationStatus =
    raw === 'approved' || raw === 'verified' ? 'approved' : raw === 'rejected' ? 'rejected' : 'pending';
  const reason = typeof p.rejection_reason === 'string' && p.rejection_reason.trim() ? p.rejection_reason : null;
  return { status, rejectionReason: reason };
}

export function useVerificationStatus(role: 'worker' | 'employer' | null) {
  return useQuery({
    queryKey: ['profile', role, 'verification'],
    queryFn: async () => (role === 'worker' ? getWorkerProfile() : getEmployerProfile()) as Promise<unknown>,
    enabled: role !== null,
    select: toVerificationInfo,
  });
}
