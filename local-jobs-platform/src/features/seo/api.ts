import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import type { Language } from '../../types';
import type { Job } from '../jobs/api';

export interface SeoLink {
  label: string;
  /** Site-relative, language prefix included. */
  path: string;
  count?: number;
}

export interface SeoCluster {
  key: string;
  title: string;
  links: SeoLink[];
}

/** One public page as the server builds it (local-jobs-backend/src/modules/seo/service.ts `SeoPage`). */
export interface SeoPage {
  kind: 'listing' | 'job';
  lang: Language;
  status: 200 | 404;
  robots: string;
  title: string;
  description: string;
  h1: string;
  canonical: string;
  alternates: { en: string; hi: string };
  breadcrumbs: SeoLink[];
  faq: { q: string; a: string }[];
  clusters: SeoCluster[];
  jsonLd: object[];
  /** Listing pages: exactly the GET /api/public/jobs filter for the page's list, and its total. */
  filter?: { city?: string; category?: string; employment_type?: string; experience_level?: number };
  total?: number;
  city?: { slug: string; name: string; name_hi: string | null; state: string | null };
  category?: string;
  /** Job pages: the public job, and up to 6 similar open jobs. */
  job?: Job;
  similar?: Job[];
}

/** The page's data for a site path (`/hi/driver-jobs-in-lucknow`). A 404 page still arrives, with its suggestions. */
export function useSeoPage(path: string) {
  return useQuery({
    queryKey: ['seo', 'page', path],
    queryFn: async () => (await api.get('/api/public/seo/page', { params: { path } })).data.data as SeoPage,
    staleTime: 5 * 60 * 1000,
  });
}
