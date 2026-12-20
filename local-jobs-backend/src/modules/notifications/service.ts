import { AppError } from '../../platform/http/app-error';
import { enqueue } from '../../platform/queue';
import * as repo from './repository';

const LIST_LIMIT = 50;

export const listMine = (userId: string) => repo.listForUser(userId, LIST_LIMIT);

export async function markRead(notificationId: string, userId: string): Promise<void> {
  if (!(await repo.markRead(notificationId, userId))) throw AppError.notFound('Notification not found');
}

export const markAllRead = (userId: string) => repo.markAllRead(userId);

export const getPreferences = (userId: string) => repo.getPreferences(userId);

export async function savePreferences(userId: string, prefs: repo.Preferences): Promise<repo.Preferences> {
  await repo.savePreferences(userId, prefs);
  return repo.getPreferences(userId);
}

export const registerPushToken = (userId: string, token: string, platform: string) => repo.upsertPushToken(userId, token, platform);
export const removePushToken = (userId: string, token: string) => repo.deletePushToken(userId, token);

/**
 * Hands a notification to the outbox in the background, so a failure never fails the request that
 * triggered it (ARCHITECTURE §1 principle 5). Callers that can enqueue inside their own
 * transaction should call enqueueNotification with a catalog template instead.
 */
export function notify(userIds: string | string[], notification: repo.NewNotification): void {
  const recipients = Array.isArray(userIds) ? userIds : [userIds];
  enqueue(`notify:${notification.type}`, () => repo.enqueueGeneric(recipients, notification));
}
