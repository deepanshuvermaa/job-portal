import { Briefcase, Flag, IndianRupee, Inbox, LayoutDashboard, MessageSquareQuote, ScrollText, ShieldCheck, Star, Users } from 'lucide-react';
import type { NavTab } from '../../app/navigation';
import type { AdminPermission } from './api';

export interface AdminNavTab extends NavTab {
  /** Hidden from admins whose role cannot use the screen. */
  permission: AdminPermission;
}

export const ADMIN_TABS: AdminNavTab[] = [
  { to: '/admin/dashboard', icon: LayoutDashboard, labelKey: 'adminNav.overview', match: ['/admin/dashboard'], permission: 'dashboard.view' },
  { to: '/admin/queues', icon: Inbox, labelKey: 'adminNav.queues', match: ['/admin/queues'], permission: 'queues.view' },
  { to: '/admin/users', icon: Users, labelKey: 'adminNav.users', match: ['/admin/users'], permission: 'users.view' },
  { to: '/admin/jobs', icon: Briefcase, labelKey: 'adminNav.jobs', match: ['/admin/jobs'], permission: 'jobs.moderate' },
  { to: '/admin/reports', icon: Flag, labelKey: 'adminNav.reports', match: ['/admin/reports'], permission: 'reports.handle' },
  { to: '/admin/reviews', icon: Star, labelKey: 'adminNav.reviews', match: ['/admin/reviews'], permission: 'reviews.moderate' },
  { to: '/admin/audit', icon: ScrollText, labelKey: 'adminNav.audit', match: ['/admin/audit'], permission: 'audit.view' },
  { to: '/admin/billing', icon: IndianRupee, labelKey: 'adminNav.billing', match: ['/admin/billing'], permission: 'billing.manage' },
  { to: '/admin/team', icon: ShieldCheck, labelKey: 'adminNav.team', match: ['/admin/team'], permission: 'admins.manage' },
  { to: '/admin/testimonials', icon: MessageSquareQuote, labelKey: 'adminNav.testimonials', match: ['/admin/testimonials'], permission: 'content.manage' },
];
