import React from 'react';
import { useLocation } from 'react-router-dom';
import { ErrorState, SkeletonList } from '../../../shared/ui';
import { PageLanguage, useI18n } from '../../../shared/lib/i18n';
import { PublicHeader } from '../../../components/landing/PublicHeader';
import { SEOFooter } from '../../../components/landing/SEOFooter';
import { NotFound } from '../../../pages/NotFound';
import { citySlug } from '../../cities/cityArt';
import { useSeoPage, type SeoPage } from '../api';
import { seoRoute, sitePath } from '../paths';
import { usePageMeta } from '../usePageMeta';
import { JobBody } from './JobBody';
import { ListingBody } from './ListingBody';

/** The city whose picture closes a job page. A listing already opens with its city, so its footer shows other cities. */
function footerCity(page: SeoPage | undefined): { slug: string; name: string } | undefined {
  if (page?.kind !== 'job') return undefined;
  if (page.city) return { slug: page.city.slug, name: page.lang === 'hi' ? page.city.name_hi ?? page.city.name : page.city.name };
  if (page.job?.city) return { slug: citySlug(page.job.city), name: page.job.city };
  return undefined;
}

const SeoPageBody: React.FC<{ path: string; kind: 'listing' | 'job' }> = ({ path, kind }) => {
  const { t, lang } = useI18n();
  const query = useSeoPage(path);
  const page = query.data;
  usePageMeta(page);
  const other = lang === 'hi' ? 'en' : 'hi';

  return (
    // Room for the job page's sticky Apply bar on phones, in the footer's colour.
    <div className={kind === 'job' ? 'min-h-screen bg-gray-950 pb-20 lg:pb-0' : 'min-h-screen bg-gray-50'}>
      <PublicHeader alternatePath={page ? sitePath(page.alternates[other]) : undefined} />
      <main className="bg-gray-50">
        {query.isPending && (
          <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
            <SkeletonList count={4} />
          </div>
        )}
        {query.isError && (
          <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
            <ErrorState error={query.error} title={t('seoPages.loadError')} onRetry={() => query.refetch()} />
          </div>
        )}
        {page && (page.kind === 'job' ? <JobBody page={page} /> : <ListingBody page={page} />)}
      </main>
      <SEOFooter city={footerCity(page)} />
    </div>
  );
};

/**
 * The public pages search engines index: `/jobs-in-lucknow`, `/driver-jobs-in-lucknow`, `/driver-jobs` and
 * `/job/<slug>-<id>`, each also under `/hi`. The URL fixes the page's language. Any other path is the not-found page.
 */
export const SeoPageRoute: React.FC = () => {
  const { pathname } = useLocation();
  const route = seoRoute(pathname);
  if (!route) return <NotFound />;
  return (
    <PageLanguage value={route.lang}>
      <SeoPageBody key={pathname} path={pathname} kind={route.kind} />
    </PageLanguage>
  );
};
