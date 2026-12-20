import React from 'react';
import { Button } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';

/** Previous / next for the short history lists on the credits screen. */
export const Pager: React.FC<{ page: number; totalPages: number; busy: boolean; onPage: (page: number) => void }> = ({
  page,
  totalPages,
  busy,
  onPage,
}) => {
  const { t } = useI18n();
  if (totalPages <= 1) return null;
  return (
    <nav className="mt-3 flex items-center justify-between gap-3" aria-label={t('ui.pageOf', { page, total: totalPages })}>
      <Button variant="outline" disabled={page <= 1 || busy} onClick={() => onPage(page - 1)}>{t('ui.previous')}</Button>
      <span className="text-base text-gray-700">{t('ui.pageOf', { page, total: totalPages })}</span>
      <Button variant="outline" disabled={page >= totalPages || busy} onClick={() => onPage(page + 1)}>{t('ui.next')}</Button>
    </nav>
  );
};
