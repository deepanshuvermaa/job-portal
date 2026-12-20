import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { ADMIN_PAGE_SIZE, adminKeys, unwrap, useAdminMutation } from './api';

export type ReviewVisibility = 'all' | 'hidden' | 'visible';

export interface AdminReview {
  id: string;
  rating: number;
  comment: string | null;
  review_type: string | null;
  created_at: string;
  hidden: boolean;
  job_title: string | null;
  reviewer_name: string | null;
  reviewee_name: string | null;
}

const HIDDEN_PARAM: Record<ReviewVisibility, boolean | undefined> = { all: undefined, hidden: true, visible: false };

export function useAdminReviews(visibility: ReviewVisibility) {
  return useInfiniteQuery({
    queryKey: [...adminKeys.all, 'reviews', visibility] as const,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      unwrap<AdminReview[]>(await api.get('/api/admin/reviews', { params: { hidden: HIDDEN_PARAM[visibility], page: pageParam, limit: ADMIN_PAGE_SIZE } })),
    getNextPageParam: (last, pages) => (last.length === ADMIN_PAGE_SIZE ? pages.length + 1 : undefined),
  });
}

export function useSetReviewVisible() {
  return useAdminMutation(({ reviewId, visible, reason }: { reviewId: string; visible: boolean; reason?: string }) =>
    !visible && reason
      ? api.put(`/api/admin/reviews/${reviewId}/hide`, { reason })
      : api.put(`/api/admin/reviews/${reviewId}/${visible ? 'show' : 'hide'}`)
  );
}
