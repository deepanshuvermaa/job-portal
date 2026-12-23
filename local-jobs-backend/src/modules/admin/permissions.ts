/**
 * The one place that decides what an admin may do. Routes name a permission; nothing else in the
 * codebase compares roles. Roles live in `admin_roles`; `users.role = 'admin'` only opens the door.
 */
import type { Request, RequestHandler } from 'express';
import { authenticate, currentUser, requireRole } from '../../platform/auth/authenticate';
import { db } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import type { QueueName } from './schemas';

export const ADMIN_ROLES = ['super_admin', 'moderator', 'support'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const PERMISSIONS = [
  'dashboard.view',
  'queues.view',
  'verification.decide',
  'jobs.moderate',
  'reports.handle',
  'reviews.moderate',
  'users.view',
  'users.ban',
  'users.delete',
  /** Setting someone's password lets the admin sign in as them, so it stays with the owner-level role. */
  'users.credentials',
  'audit.view',
  'billing.manage',
  /** Who has console access and with which role. */
  'admins.manage',
  /** What the public site shows as an endorsement (testimonials): it speaks for the company, so owner only. */
  'content.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const SUPPORT: readonly Permission[] = ['dashboard.view', 'queues.view', 'reports.handle', 'users.view'];
const MODERATOR: readonly Permission[] = [
  ...SUPPORT,
  'verification.decide',
  'jobs.moderate',
  'reviews.moderate',
  'users.ban',
  'audit.view',
];

/** Support answers users and handles reports; moderators decide content and accounts; only the owner-level role deletes. */
export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  support: SUPPORT,
  moderator: MODERATOR,
  super_admin: PERMISSIONS,
};

export const can = (role: AdminRole, permission: Permission): boolean => ROLE_PERMISSIONS[role].includes(permission);

export async function findAdminRole(userId: string): Promise<AdminRole | null> {
  const row = await db.selectFrom('admin_roles').select('role').where('user_id', '=', userId).executeTakeFirst();
  return (row?.role as AdminRole | undefined) ?? null;
}

/** Any signed-in admin account, with or without a role: the console asks who it is before it knows what to show. */
export const adminSession: RequestHandler[] = [authenticate, requireRole('admin')];

/**
 * Authenticated admin whose role grants `permission`. An admin without a role row can do nothing.
 * Pass a function when the permission depends on the request, as a queue decision does (CONTRACTS A21).
 */
export function requireAdminPermission(permission: Permission | ((req: Request) => Permission)): RequestHandler[] {
  const check: RequestHandler = (req, _res, next) => {
    const needed = typeof permission === 'function' ? permission(req) : permission;
    findAdminRole(currentUser(req).userId)
      .then(role => next(role && can(role, needed) ? undefined : AppError.forbidden()))
      .catch(next);
  };
  return [authenticate, requireRole('admin'), check];
}

/** Deciding in a queue needs the same permission as the single-item action it stands for. */
const QUEUE_DECISION: Record<QueueName, Permission> = {
  employer_verification: 'verification.decide',
  worker_id_check: 'verification.decide',
  flagged_jobs: 'jobs.moderate',
  reports: 'reports.handle',
};

/** An unknown queue name falls back to queues.view, so validation answers it with a 400. */
export const queueDecisionPermission = (req: Request): Permission =>
  QUEUE_DECISION[req.params.queue as QueueName] ?? 'queues.view';

/** Resolving a report can take its job down, which is a job-moderation decision: support may close reports, not remove jobs. */
export const reportUpdatePermission = (req: Request): Permission => (req.body?.action === 'take_down_job' ? 'jobs.moderate' : 'reports.handle');

/** Returning a credit is a money decision: a moderator may revoke a contact, only billing.manage may also refund it (CONTRACTS A30). */
export const revokeUnlockPermission = (req: Request): Permission => (req.body?.refund_credit === true ? 'billing.manage' : 'users.ban');
