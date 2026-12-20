import React from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Settings } from 'lucide-react';
import { Button, EmptyState, ErrorState, PageHeader, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { apiErrorMessage } from '../shared/lib/apiError';
import { useAuthStore } from '../store/authStore';
import { useMarkAllNotificationsRead, useMarkNotificationRead, useNotifications } from '../features/notifications/api';
import { groupByDay } from '../features/notifications/groupByDay';
import { notificationTarget } from '../features/notifications/links';
import NotificationItem from '../features/notifications/components/NotificationItem';

export const Notifications: React.FC = () => {
  const { t, lang } = useI18n();
  const role = useAuthStore((s) => s.user?.role);
  const notifications = useNotifications();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const items = notifications.data ?? [];
  const groups = groupByDay(items, lang, { today: t('notifications.today'), yesterday: t('notifications.yesterday') });
  const onError = (error: unknown) => toast.error(apiErrorMessage(error, t));

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader
        title={t('notifications.title')}
        actions={
          <>
            {items.some((n) => !n.is_read) && (
              <Button variant="ghost" size="sm" loading={markAll.isPending} onClick={() => markAll.mutate(undefined, { onError })} icon={<CheckCheck className="h-4 w-4" aria-hidden="true" />}>
                {t('notifications.markAll')}
              </Button>
            )}
            <Link to="/notifications/settings" aria-label={t('notifications.settings')} className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
              <Settings className="h-5 w-5" aria-hidden="true" />
            </Link>
          </>
        }
      />
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-4">
        {notifications.isPending && <SkeletonList count={4} />}
        {notifications.isError && <ErrorState error={notifications.error} title={t('notifications.loadError')} onRetry={() => notifications.refetch()} />}
        {notifications.isSuccess && items.length === 0 && (
          <EmptyState
            icon={Bell}
            title={t('notifications.empty')}
            description={t('notifications.emptyHint')}
            action={
              role === 'employer'
                ? { label: t('notifications.emptyActionEmployer'), to: '/employer/jobs' }
                : { label: t('notifications.emptyActionWorker'), to: '/worker/jobs' }
            }
          />
        )}
        {groups.map((group) => (
          <section key={group.key} aria-label={group.label} className="space-y-2">
            <h2 className="px-1 text-base font-semibold text-gray-700">{group.label}</h2>
            {group.items.map((n) => (
              <NotificationItem
                key={n.id}
                notification={n}
                to={notificationTarget(n, role)}
                onOpen={() => !n.is_read && markRead.mutate(n.id, { onError })}
              />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
};
