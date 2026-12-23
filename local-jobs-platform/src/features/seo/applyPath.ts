import type { UserRole } from '../../types';

/**
 * Where Apply goes for a public job: a job seeker opens the job in their account (where Apply is one tap), anyone
 * signed out signs in first and lands there. Employers and admins cannot apply, so they get no button (null).
 */
export function applyPath(role: UserRole | undefined, jobId: string): string | null {
  const inAccount = `/worker/jobs/${jobId}`;
  if (!role) return `/auth/phone?intent=worker&next=${encodeURIComponent(inAccount)}`;
  return role === 'worker' ? inAccount : null;
}
