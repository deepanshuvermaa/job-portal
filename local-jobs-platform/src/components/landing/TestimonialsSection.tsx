import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Quote } from 'lucide-react';
import { api } from '../../services/api';
import { sizedImageUrl } from '../../shared/lib/imageUrl';
import { initialsOf } from '../../shared/lib/initials';
import type { Language } from '../../types';

interface Testimonial {
  id: string;
  quote: string;
  quote_hindi: string | null;
  author_name: string;
  /** Their work: "Delivery rider", "Shop owner". */
  author_role: string | null;
  /** Their business and/or city: "Sharma Sweets, Lucknow". */
  author_company: string | null;
  photo_url: string | null;
}

const AVATAR_TONES = ['bg-blue-100 text-blue-800', 'bg-green-100 text-green-800', 'bg-amber-100 text-amber-900', 'bg-rose-100 text-rose-800', 'bg-violet-100 text-violet-800'];

/** The same person always gets the same colour. */
const toneOf = (name: string) => AVATAR_TONES[Array.from(name).reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0) % AVATAR_TONES.length];

/**
 * What real users said, as entered by the team in the admin console (`GET /api/public/testimonials`). Renders nothing
 * until there is at least one: invented quotes or ratings would be fake reviews.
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
          {data.slice(0, 6).map((t) => {
            const hindi = lang === 'hi' && Boolean(t.quote_hindi);
            const detail = [t.author_role, t.author_company].filter(Boolean).join(' · ');
            return (
              <li key={t.id}>
                <figure className="flex h-full flex-col rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
                  <Quote className="h-8 w-8 text-primary-300" aria-hidden="true" />
                  <blockquote lang={hindi ? 'hi' : 'en'} className="mt-3 flex-1 text-lg leading-relaxed text-gray-800">
                    {hindi ? t.quote_hindi : t.quote}
                  </blockquote>
                  <figcaption className="mt-6 flex items-center gap-3 border-t border-gray-100 pt-4">
                    {t.photo_url ? (
                      <img src={sizedImageUrl(t.photo_url, 56)} alt="" width={56} height={56} loading="lazy" className="h-14 w-14 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span aria-hidden="true" className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-semibold ${toneOf(t.author_name)}`}>
                        {initialsOf(t.author_name)}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block text-lg font-semibold text-gray-900">{t.author_name}</span>
                      {detail && <span className="block text-base text-gray-600">{detail}</span>}
                    </span>
                  </figcaption>
                </figure>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
};
