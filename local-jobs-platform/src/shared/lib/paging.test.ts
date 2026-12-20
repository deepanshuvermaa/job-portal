import { describe, expect, it, vi } from 'vitest';
import { api } from '../../services/api';
import { fetchListPage, flattenPages } from './paging';

vi.mock('../../services/api', () => ({ api: { get: vi.fn() } }));

describe('fetchListPage', () => {
  it('reads the shared { data, pagination } shape and keeps extra fields', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { success: true, data: [{ id: 'a' }], pagination: { page: 2, limit: 1, total: 3, totalPages: 3 }, counts: { open: 2 } } });
    const page = await fetchListPage('/api/employers/jobs', 2, 1);
    expect(api.get).toHaveBeenCalledWith('/api/employers/jobs', { params: { page: 2, limit: 1 } });
    expect(page).toEqual({ items: [{ id: 'a' }], page: 2, totalPages: 3, total: 3, extra: { counts: { open: 2 } } });
  });

  it('treats a reply without pagination as the only page', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { success: true, data: [{ id: 'a' }, { id: 'b' }] } });
    expect(await fetchListPage('/x', 1, 20)).toMatchObject({ page: 1, totalPages: 1, total: 2 });
  });
});

describe('flattenPages', () => {
  it('joins the loaded pages and reports the server total from the first', () => {
    const list = flattenPages({
      pageParams: [1, 2],
      pages: [
        { items: [1, 2], page: 1, totalPages: 3, total: 5, extra: { counts: { open: 5 } } },
        { items: [3, 4], page: 2, totalPages: 3, total: 5, extra: {} },
      ],
    });
    expect(list).toEqual({ items: [1, 2, 3, 4], total: 5, extra: { counts: { open: 5 } } });
  });
});
