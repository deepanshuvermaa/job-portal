import { Bell, Bookmark, Briefcase, ClipboardList, Home, Search, User, UserCircle, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { UserRole } from '../types';

export interface NavTab {
  to: string;
  icon: LucideIcon;
  labelKey: string;
  /** Path prefixes that also count as this tab (detail pages, sub-pages). */
  match: string[];
}

export const NAV_TABS: Record<Exclude<UserRole, 'admin'>, NavTab[]> = {
  worker: [
    { to: '/worker/jobs', icon: Search, labelKey: 'nav.jobs', match: ['/worker/jobs', '/worker/employers', '/worker/job-alerts', '/report/job'] },
    { to: '/worker/applications', icon: ClipboardList, labelKey: 'nav.applied', match: ['/worker/applications'] },
    { to: '/worker/saved-jobs', icon: Bookmark, labelKey: 'nav.saved', match: ['/worker/saved-jobs'] },
    { to: '/notifications', icon: Bell, labelKey: 'nav.alerts', match: ['/notifications'] },
    { to: '/worker/dashboard', icon: User, labelKey: 'nav.profile', match: ['/worker/dashboard', '/worker/profile', '/reports', '/report/user'] },
  ],
  employer: [
    { to: '/employer/dashboard', icon: Home, labelKey: 'nav.home', match: ['/employer/dashboard', '/notifications'] },
    { to: '/employer/jobs', icon: Briefcase, labelKey: 'nav.jobs', match: ['/employer/jobs', '/employer/post-job', '/employer/templates'] },
    { to: '/employer/applicants', icon: Users, labelKey: 'nav.applicants', match: ['/employer/applicants'] },
    { to: '/employer/browse-workers', icon: Search, labelKey: 'nav.findWorkers', match: ['/employer/browse-workers', '/employer/workers'] },
    { to: '/employer/profile', icon: UserCircle, labelKey: 'nav.account', match: ['/employer/profile', '/employer/pricing', '/employer/interviews', '/reports', '/report/'] },
  ],
};

/** Signed-in app screens only: never on landing, login/signup, public pages or 404. */
const APP_PREFIXES = ['/worker/', '/employer/', '/notifications', '/reports', '/report/'];
const EXCLUDED = ['/worker/signup', '/employer/signup', '/employer/verification-pending'];

export function isAppRoute(pathname: string): boolean {
  return APP_PREFIXES.some((p) => pathname.startsWith(p)) && !EXCLUDED.some((p) => pathname.startsWith(p));
}

export function activeTab(tabs: NavTab[], pathname: string): string | undefined {
  // The longest matching prefix wins, so /employer/jobs/1/applications stays on Jobs.
  let best: { to: string; length: number } | undefined;
  for (const tab of tabs) {
    for (const prefix of tab.match) {
      if (pathname.startsWith(prefix) && (!best || prefix.length > best.length)) best = { to: tab.to, length: prefix.length };
    }
  }
  return best?.to;
}

export const isAdminRoute = (pathname: string) => pathname.startsWith('/admin/') && !pathname.startsWith('/admin/login');
