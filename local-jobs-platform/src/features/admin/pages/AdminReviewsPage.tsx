import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { EyeOff, Eye, Star } from 'lucide-react';
import { Button, Card, Chip, EmptyState, ErrorState, SkeletonList, useConfirm } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { formatDate } from '../../../shared/lib/format';
import { AdminPage } from '../components/AdminPage';
import { useAdminReviews, useSetReviewVisible, type AdminReview, type ReviewVisibility } from '../reviews.api';

const FILTERS: ReviewVisibility[] = ['all', 'hidden', 'visible'];
const FILTER_LABEL: Record<ReviewVisibility, string> = { all: 'filterAll', hidden: 'filterHidden', visible: 'filterVisible' };

const ReviewCard: React.FC<{ review: AdminReview; busy: boolean; onToggle: () => void }> = ({ review, busy, onToggle }) => {
  const { t, lang } = useI18n();
  const unknown = t('adminReports.unknown');
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-lg font-semibold text-gray-900">
          <Star className="h-5 w-5 text-amber-500" aria-hidden="true" />
          {t('adminReviews.stars', { count: review.rating })}
        </p>
        {review.hidden && <span className="rounded-full bg-gray-100 px-3 py-0.5 text-base font-medium text-gray-800">{t('adminReviews.hiddenBadge')}</span>}
      </div>
      <p className="mt-1 text-base text-gray-800">{t('adminReviews.people', { reviewer: review.reviewer_name ?? unknown, reviewee: review.reviewee_name ?? unknown })}</p>
      {review.job_title && <p className="text-base text-gray-700">{t('adminReviews.job', { title: review.job_title })}</p>}
      <p className="mt-2 break-words text-base text-gray-900">{review.comment ?? t('adminReviews.noComment')}</p>
      <p className="mt-2 text-base text-gray-600">{formatDate(review.created_at, lang)}</p>
      <div className="mt-3 border-t border-gray-100 pt-3">
        <Button
          size="sm"
          variant={review.hidden ? 'outline' : 'danger'}
          loading={busy}
          onClick={onToggle}
          icon={review.hidden ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
        >
          {t(review.hidden ? 'adminReviews.show' : 'adminReviews.hide')}
        </Button>
      </div>
    </Card>
  );
};

/** Reviews for moderators: find one, hide it so it stops counting in the rating, or show it again. */
export const AdminReviewsPage: React.FC = () => {
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const [visibility, setVisibility] = useState<ReviewVisibility>('all');
  const reviews = useAdminReviews(visibility);
  const toggle = useSetReviewVisible();
  const items = reviews.data?.pages.flat() ?? [];

  const change = async (review: AdminReview) => {
    const show = review.hidden;
    const ok = await confirmAction({
      title: t(show ? 'adminReviews.confirmShowTitle' : 'adminReviews.confirmHideTitle'),
      message: t(show ? 'adminReviews.confirmShowBody' : 'adminReviews.confirmHideBody'),
      confirmLabel: t(show ? 'adminReviews.show' : 'adminReviews.hide'),
      tone: show ? 'primary' : 'danger',
    });
    if (!ok) return;
    toggle.mutate(
      { reviewId: review.id, visible: show },
      { onSuccess: () => toast.success(t('adminReviews.saved')), onError: (error) => toast.error(apiErrorMessage(error, t)) }
    );
  };

  return (
    <AdminPage title={t('adminReviews.title')} subtitle={t('adminReviews.subtitle')}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('adminReviews.title')}>
          {FILTERS.map((value) => (
            <Chip key={value} selected={visibility === value} onToggle={() => setVisibility(value)}>
              {t(`adminReviews.${FILTER_LABEL[value]}`)}
            </Chip>
          ))}
        </div>
        {reviews.isPending && <SkeletonList count={3} />}
        {reviews.isError && <ErrorState error={reviews.error} title={t('adminReviews.loadError')} onRetry={() => reviews.refetch()} />}
        {reviews.isSuccess && items.length === 0 && <EmptyState icon={Star} title={t('adminReviews.empty')} description={t('adminReviews.emptyHint')} />}
        {items.map((review) => (
          <ReviewCard key={review.id} review={review} busy={toggle.isPending && toggle.variables?.reviewId === review.id} onToggle={() => change(review)} />
        ))}
        {reviews.hasNextPage && (
          <div className="text-center">
            <Button variant="outline" loading={reviews.isFetchingNextPage} onClick={() => reviews.fetchNextPage()}>{t('adminReviews.loadMore')}</Button>
          </div>
        )}
      </div>
    </AdminPage>
  );
};
