import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPinOff, SearchX, SlidersHorizontal } from 'lucide-react';
import { Button, Chip, EmptyState, ErrorState, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { useAuthStore } from '../../../store/authStore';
import { WORK_TYPES } from '../../../utils/constants';
import { FAQSection } from '../../../components/landing/FAQSection';
import { CityArt } from '../../cities/CityArtImage';
import { useJobSearch, type JobSearchFilters } from '../../jobs/api';
import type { SeoPage } from '../api';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { LinkClusters } from '../components/LinkClusters';
import { ListingJob } from '../components/ListingJob';
import { applyPath } from '../applyPath';

/** Monthly pay floors offered as filters; the API takes `min_salary`. */
const PAY_STEPS = [10000, 15000, 20000, 30000];

/** The extra filters a visitor picked, kept in the query string (`?type=part-time&fresher=1&pay=15000`). */
function readExtra(params: URLSearchParams): JobSearchFilters {
  const extra: JobSearchFilters = {};
  const type = params.get('type');
  if (type && WORK_TYPES.some((w) => w.value === type)) extra.employment_type = type;
  if (params.get('fresher') === '1') extra.experience_level = 0;
  const pay = Number(params.get('pay'));
  if (PAY_STEPS.includes(pay)) extra.min_salary = pay;
  return extra;
}

function writeExtra(extra: JobSearchFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (extra.employment_type) params.set('type', extra.employment_type);
  if (extra.experience_level === 0) params.set('fresher', '1');
  if (extra.min_salary) params.set('pay', String(extra.min_salary));
  return params;
}

const Filters: React.FC<{ page: SeoPage; extra: JobSearchFilters; onChange: (next: JobSearchFilters) => void }> = ({ page, extra, onChange }) => {
  const { t, lang } = useI18n();
  const count = Object.keys(extra).length;
  const more = new URLSearchParams();
  if (page.filter?.city) more.set('city', page.filter.city);
  if (page.filter?.category) more.set('category', page.filter.category);
  const legend = 'text-base font-semibold text-gray-900';

  const groups = (
    <div className="space-y-5">
      {page.filter?.employment_type === undefined && (
        <fieldset>
          <legend className={legend}>{t('seoPages.jobType')}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            <Chip selected={!extra.employment_type} onToggle={() => onChange({ ...extra, employment_type: undefined })}>
              {t('seoPages.anyType')}
            </Chip>
            {WORK_TYPES.map((type) => (
              <Chip
                key={type.value}
                selected={extra.employment_type === type.value}
                onToggle={(on) => onChange({ ...extra, employment_type: on ? type.value : undefined })}
              >
                {lang === 'hi' ? type.labelHi : type.label}
              </Chip>
            ))}
          </div>
        </fieldset>
      )}
      {page.filter?.experience_level === undefined && (
        <fieldset>
          <legend className={legend}>{t('seoPages.experience')}</legend>
          <div className="mt-2">
            <Chip selected={extra.experience_level === 0} onToggle={(on) => onChange({ ...extra, experience_level: on ? 0 : undefined })}>
              {t('seoPages.fresherOnly')}
            </Chip>
          </div>
        </fieldset>
      )}
      <fieldset>
        <legend className={legend}>{t('seoPages.pay')}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          <Chip selected={!extra.min_salary} onToggle={() => onChange({ ...extra, min_salary: undefined })}>
            {t('seoPages.anyPay')}
          </Chip>
          {PAY_STEPS.map((amount) => (
            <Chip key={amount} selected={extra.min_salary === amount} onToggle={(on) => onChange({ ...extra, min_salary: on ? amount : undefined })}>
              {t('seoPages.payAtLeast', { amount: amount.toLocaleString('en-IN') })}
            </Chip>
          ))}
        </div>
      </fieldset>
      {count > 0 && (
        <Button type="button" variant="ghost" onClick={() => onChange({})}>
          {t('seoPages.clearFilters')}
        </Button>
      )}
      <Link to={`/jobs?${more.toString()}`} className="inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline-offset-4 hover:underline">
        {t('seoPages.moreFilters')}
      </Link>
    </div>
  );

  return (
    <>
      <details className="group rounded-2xl border border-gray-200 bg-white lg:hidden">
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 text-base font-semibold text-gray-900 [&::-webkit-details-marker]:hidden">
          {count ? t('seoPages.filtersApplied', { count }) : t('seoPages.filters')}
          <SlidersHorizontal className="h-5 w-5 text-gray-600" aria-hidden="true" />
        </summary>
        <div className="border-t border-gray-100 px-4 pb-4 pt-4">{groups}</div>
      </details>
      <aside className="hidden lg:block">
        <div className="sticky top-20 rounded-2xl border border-gray-200 bg-white p-5">
          <h2 className="mb-4 text-lg font-semibold text-gray-900">{t('seoPages.filters')}</h2>
          {groups}
        </div>
      </aside>
    </>
  );
};

/**
 * A city and/or work listing in the Job Hai pattern: breadcrumbs, a counted H1 beside the city's picture, quick
 * filters, the jobs (salary first, Apply and WhatsApp on every card), then link clusters and the FAQ.
 */
export const ListingBody: React.FC<{ page: SeoPage }> = ({ page }) => {
  const { t } = useI18n();
  const role = useAuthStore((s) => (s.isAuthenticated ? s.user?.role : undefined));
  const [params, setParams] = useSearchParams();
  const extra = readExtra(params);
  const hasJobs = page.status === 200 && (page.total ?? 0) > 0;
  const search = useJobSearch({ ...page.filter, ...extra }, hasJobs);
  const jobs = search.data?.pages.flatMap((p) => p.items) ?? [];
  const setExtra = (next: JobSearchFilters) => setParams(writeExtra(next), { replace: true, preventScrollReset: true });

  return (
    <>
      <section className="border-b border-gray-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
          <Breadcrumbs links={page.breadcrumbs} />
          <div className="mt-4 grid items-center gap-5 md:grid-cols-[1fr_20rem] lg:grid-cols-[1fr_26rem]">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight text-gray-900 sm:text-4xl">{page.h1}</h1>
            {page.city && (
              <div className="order-first aspect-[2/1] overflow-hidden rounded-2xl shadow-md ring-1 ring-black/5 md:order-none md:aspect-[16/9]">
                <CityArt city={page.city.slug} priority sizes="(min-width: 1024px) 26rem, (min-width: 768px) 20rem, 100vw" />
              </div>
            )}
          </div>
        </div>
      </section>

      <div className={hasJobs ? 'mx-auto grid max-w-6xl gap-4 px-4 py-6 sm:px-6 lg:grid-cols-[17rem_1fr] lg:gap-8 lg:py-8' : 'mx-auto max-w-6xl px-4 py-6 sm:px-6'}>
        {hasJobs && <Filters page={page} extra={extra} onChange={setExtra} />}
        <div className="min-w-0 space-y-4">
          {page.status === 404 && (
            <EmptyState icon={MapPinOff} title={t('seoPages.notFoundTitle')} description={t('seoPages.notFoundText')} action={{ label: t('seoPages.seeAllJobs'), to: '/jobs' }} />
          )}
          {page.status === 200 && !hasJobs && (
            <EmptyState icon={SearchX} title={t('seoPages.noJobsTitle')} description={t('seoPages.noJobsText')} action={{ label: t('seoPages.seeAllJobs'), to: '/jobs' }} />
          )}
          {hasJobs && search.isPending && <SkeletonList count={4} />}
          {search.isError && <ErrorState error={search.error} title={t('publicJobs.loadError')} onRetry={() => search.refetch()} />}
          {search.isSuccess && jobs.length === 0 && (
            <EmptyState icon={SearchX} title={t('seoPages.noMatchTitle')} description={t('seoPages.noMatchText')} action={{ label: t('seoPages.clearFilters'), onClick: () => setExtra({}) }} />
          )}
          {jobs.map((job) => (
            <ListingJob key={job.id} job={job} apply={applyPath(role, job.id)} />
          ))}
          {search.hasNextPage && (
            <Button variant="outline" size="lg" fullWidth loading={search.isFetchingNextPage} onClick={() => search.fetchNextPage()}>
              {t('jobSearch.loadMore')}
            </Button>
          )}
        </div>
      </div>

      {page.clusters.length > 0 && (
        <div className="border-t border-gray-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
            <LinkClusters clusters={page.clusters} />
          </div>
        </div>
      )}
      <FAQSection title={t('seoPages.faqTitle')} items={page.faq} structuredData={false} />
    </>
  );
};
