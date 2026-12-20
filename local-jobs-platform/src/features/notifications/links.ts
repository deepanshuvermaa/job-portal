import { notificationLinks, type AppNotification } from './api';

/**
 * Where a notification opens. New rows carry the app path the server chose for this user's role;
 * rows written before that fall back to the ids in their metadata.
 */
export function notificationTarget(n: AppNotification, role: string | undefined): string | null {
  if (n.link?.startsWith('/')) return n.link;
  const links = notificationLinks(n);
  if (links.interview_id) return role === 'employer' ? '/employer/interviews' : '/worker/applications';
  if (links.job_id) return role === 'worker' ? `/worker/jobs/${links.job_id}` : `/employer/jobs/${links.job_id}/applications`;
  return null;
}
