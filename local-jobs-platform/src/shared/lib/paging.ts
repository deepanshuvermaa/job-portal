import { useInfiniteQuery, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import { api } from '../../services/api';

/** One page of a server list in the shared `{ data, pagination }` shape (CONTRACTS A38). */
export interface ListPage<T> {
  items: T[];
  page: number;
  totalPages: number;
  total: number;
  /** Top-level fields the server sends beside `pagination`, e.g. `counts` on the employer's jobs. */
  extra: Record<string, unknown>;
}

/** Every loaded page flattened, with the server's total (not the number loaded so far). */
export interface PagedList<T> {
  items: T[];
  total: number;
  /** `extra` of the first page: totals the server computes over the whole list. */
  extra: Record<string, unknown>;
}

export async function fetchListPage<T>(url: string, page: number, limit: number, params?: Record<string, unknown>): Promise<ListPage<T>> {
  const { data: body } = await api.get(url, { params: { ...params, page, limit } });
  const { data, pagination, ...rest } = body ?? {};
  const extra = Object.fromEntries(Object.entries(rest).filter(([key]) => key !== 'success'));
  const items = (data ?? []) as T[];
  const total: number = pagination?.total ?? items.length;
  return { items, page, totalPages: pagination?.totalPages ?? page, total, extra };
}

export const flattenPages = <T,>(data: InfiniteData<ListPage<T>>): PagedList<T> => ({
  items: data.pages.flatMap((p) => p.items),
  total: data.pages[0]?.total ?? 0,
  extra: data.pages[0]?.extra ?? {},
});

/** A server list read a page at a time; `data` is the flattened list, and `fetchNextPage` loads more. */
export function usePagedList<T>(queryKey: QueryKey, url: string, limit: number, options: { enabled?: boolean; params?: Record<string, unknown> } = {}) {
  return useInfiniteQuery<ListPage<T>, Error, PagedList<T>, QueryKey, number>({
    queryKey,
    queryFn: ({ pageParam }) => fetchListPage<T>(url, pageParam, limit, options.params),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    select: (data) => flattenPages(data),
    enabled: options.enabled ?? true,
  });
}
