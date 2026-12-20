import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../../shared/lib/cn';
import { formatTime } from '../../../shared/lib/format';
import { useI18n } from '../../../shared/lib/i18n';
import type { AppNotification } from '../api';

interface Props {
  notification: AppNotification;
  /** Where tapping the card goes; null for a notice that is only information. */
  to: string | null;
  onOpen: () => void;
}

/** One inbox row. The whole card is the tap target; an unread dot (with a text label for screen readers) marks new ones. */
const NotificationItem: React.FC<Props> = ({ notification: n, to, onOpen }) => {
  const { t, lang } = useI18n();
  const body = (
    <>
      <span className="mt-2 flex h-3 w-3 shrink-0" aria-hidden={n.is_read}>
        {!n.is_read && <span className="h-3 w-3 rounded-full bg-primary-600" />}
        {!n.is_read && <span className="sr-only">{t('notifications.newDot')}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-base text-gray-900', n.is_read ? 'font-medium' : 'font-semibold')}>{n.title}</span>
        <span className="mt-0.5 block text-base text-gray-700">{n.message}</span>
        <span className="mt-1 block text-base text-gray-600">{formatTime(n.created_at, lang)}</span>
      </span>
      {to && <ChevronRight className="mt-2 h-5 w-5 shrink-0 text-gray-500" aria-hidden="true" />}
    </>
  );
  const classes = cn(
    'flex min-h-[64px] w-full items-start gap-3 rounded-xl border px-4 py-3 text-left',
    n.is_read ? 'border-gray-200 bg-white' : 'border-primary-200 bg-primary-50/40',
  );
  return to ? (
    <Link to={to} onClick={onOpen} className={cn(classes, 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500')}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onOpen} className={classes}>
      {body}
    </button>
  );
};

export default NotificationItem;
