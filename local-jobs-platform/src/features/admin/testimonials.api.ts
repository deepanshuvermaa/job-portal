import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { adminKeys, unwrap } from './api';

export interface AdminTestimonial {
  id: string;
  quote: string;
  quote_hindi: string | null;
  author_name: string;
  /** Their work, such as "Delivery rider". */
  author_role: string | null;
  /** Their business and/or city, such as "Sharma Sweets, Lucknow". */
  author_company: string | null;
  photo_url: string | null;
  is_active: boolean | null;
  display_order: number | null;
  created_at: string | null;
}

export interface TestimonialFields {
  author_name: string;
  author_role: string;
  author_company: string;
  quote: string;
  quote_hindi: string;
  is_active: boolean;
  display_order: number;
}

const listKey = [...adminKeys.all, 'testimonials'] as const;

/** Every testimonial, hidden ones too, in the order the home page shows them (owner only, `content.manage`). */
export function useAdminTestimonials() {
  return useQuery({ queryKey: listKey, queryFn: async () => unwrap<AdminTestimonial[]>(await api.get('/api/admin/testimonials')) });
}

/**
 * Like useAdminMutation, but the home page's list is refreshed too, so an admin sees the change there at once.
 * The refetch is not awaited: the form's own error handling must run before the shared toast fallback looks.
 */
function useTestimonialMutation<V, R = unknown>(fn: (vars: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['public', 'testimonials'] });
    },
  });
}

export function useTestimonialActions() {
  return {
    create: useTestimonialMutation(async (fields: TestimonialFields) => unwrap<AdminTestimonial>(await api.post('/api/admin/testimonials', { ...fields, consent: true }))),
    edit: useTestimonialMutation(async ({ id, ...fields }: Partial<TestimonialFields> & { id: string }) => unwrap<AdminTestimonial>(await api.put(`/api/admin/testimonials/${id}`, fields))),
    remove: useTestimonialMutation(({ id }: { id: string }) => api.delete(`/api/admin/testimonials/${id}`)),
    photo: useTestimonialMutation(async ({ id, file }: { id: string; file: File }) => {
      const form = new FormData();
      form.append('photo', file);
      return unwrap<AdminTestimonial>(await api.post(`/api/admin/testimonials/${id}/photo`, form, { headers: { 'Content-Type': 'multipart/form-data' } }));
    }),
  };
}
