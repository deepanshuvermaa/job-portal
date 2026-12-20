import React from 'react';
import { useI18n } from '../lib/i18n';
import { Button } from './Button';

export interface LoadMoreProps {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
  /** Defaults to the shared "Show more". */
  label?: string;
}

/** The "show more" button under a paged list; renders nothing once every page is loaded. */
export const LoadMore: React.FC<LoadMoreProps> = ({ query, label }) => {
  const { t } = useI18n();
  if (!query.hasNextPage) return null;
  return (
    <Button variant="outline" fullWidth loading={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
      {label ?? t('ui.showMore')}
    </Button>
  );
};
