import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { sizedImageUrl } from '../../shared/lib/imageUrl';
import type { Language } from '../../types';

interface Testimonial {
  id: string;
  quote: string;
  quote_hindi: string | null;
  author_name: string;
  author_role: string | null;
  author_company: string | null;
  photo_url: string | null;
}

/**
 * What real users said, as entered by the team (`GET /api/public/testimonials`). Renders nothing until there is at
 * least one: invented quotes or ratings would be fake reviews.
 */
export const TestimonialsSection: React.FC<{ title: string; lang: Language }> = ({ title, lang }) => {
  const { data } = useQuery({
    queryKey: ['public', 'testimonials'],
    queryFn: async () => (await api.get('/api/public/testimonials')).data.data as Testimonial[],
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  if (!data?.length) return null;
  return (
    <section aria-labelledby="testimonials-title" className="bg-gray-50 py-14 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 id="testimonials-title" className="text-center text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl">
          {title}
        </h2>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.slice(0, 6).map((t) => (
            <li key={t.id}>
              <figure className="flex h-full flex-col rounded-2xl border border-gray-200 bg-white p-6">
                <blockquote className="flex-1 text-lg leading-relaxed text-gray-800">
                  “{lang === 'hi' && t.quote_hindi ? t.quote_hindi : t.quote}”
                </blockquote>
                <figcaption className="mt-5 flex items-center gap-3">
                  {t.photo_url && (
                    <img src={sizedImageUrl(t.photo_url, 48)} alt="" width={48} height={48} loading="lazy" className="h-12 w-12 rounded-full object-cover" />
                  )}
                  <span className="min-w-0">
                    <span className="block font-semibold text-gray-900">{t.author_name}</span>
                    {(t.author_role || t.author_company) && (
                      <span className="block text-base text-gray-600">{[t.author_role, t.author_company].filter(Boolean).join(', ')}</span>
                    )}
                  </span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};
