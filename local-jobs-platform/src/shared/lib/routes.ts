import type { UserRole } from '../../types';

const HOME: Record<UserRole, string> = {
  worker: '/worker/dashboard',
  employer: '/employer/dashboard',
  admin: '/admin/dashboard',
};

/** Where "home" and a history-less Back go for this role (UX_PRINCIPLES rule 9). */
export function roleHome(role: UserRole | null | undefined): string {
  return role ? HOME[role] : '/';
}
