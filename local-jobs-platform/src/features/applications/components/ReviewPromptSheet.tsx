import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Button, Modal, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { RatingStars } from '../../../components/shared/RatingStars';
import { usePendingReviews, useSubmitReview, type PendingReview } from '../api';

const Sheet: React.FC<{ review: PendingReview; onLater: () => void }> = ({ review, onLater }) => {
  const { t } = useI18n();
  const submit = useSubmitReview();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState(false);
  const name = review.reviewee_name || t('review.them');

  const send = () => {
    if (rating === 0) return setError(true);
    submit.mutate(
      { reviewee_id: review.reviewee_id, job_id: review.job_id, rating, comment: comment.trim() || undefined },
      { onSuccess: () => toast.success(t('review.thanks')), onError: (e) => toast.error(apiErrorMessage(e, t)) }
    );
  };

  return (
    <Modal
      open
      onClose={onLater}
      title={t('review.title', { name })}
      description={t('review.forJob', { job: review.job_title })}
      footer={
        <div className="flex flex-col gap-2">
          <Button size="xl" fullWidth loading={submit.isPending} onClick={send}>{t('review.send')}</Button>
          <Button variant="ghost" fullWidth onClick={onLater}>{t('review.later')}</Button>
        </div>
      }
    >
      <p className="mb-1 text-base font-semibold text-gray-800">{t('review.rate')}</p>
      <RatingStars rating={rating} size="lg" onChange={(value) => { setRating(value); setError(false); }} />
      {error && <p role="alert" className="mt-1 text-base font-medium text-red-700">{t('review.errRating')}</p>}
      <div className="mt-3">
        <Textarea label={t('review.comment')} value={comment} maxLength={1000} onChange={(e) => setComment(e.target.value)} />
      </div>
    </Modal>
  );
};

/** A week after a hire, asks for a rating once: one sheet at a time, dismissible, and gone for the session once dismissed. */
export const ReviewPromptSheet: React.FC = () => {
  const pending = usePendingReviews();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const next = (pending.data ?? []).find((review) => !dismissed.includes(review.application_id));
  if (!next) return null;
  return <Sheet key={next.application_id} review={next} onLater={() => setDismissed((ids) => [...ids, next.application_id])} />;
};
