import React, { useState } from 'react';
import { Search, Users } from 'lucide-react';
import { Button, Card, Chip, EmptyState, ErrorState, Input, PageHeader, Select, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import CityAutocomplete from '../components/shared/CityAutocomplete';
import { JOB_CATEGORIES } from '../utils/constants';
import { BROWSE_PAGE_SIZE, useBrowseWorkers, type BrowseFilters } from '../features/employer/api';
import { WorkerCard } from '../features/employer/components/WorkerCard';

const EXPERIENCE_STEPS = [1, 2, 5];

const Filters: React.FC<{ onApply: (filters: BrowseFilters) => void }> = ({ onApply }) => {
  const { t, lang } = useI18n();
  const [draft, setDraft] = useState<BrowseFilters>({});
  const set = (patch: BrowseFilters) => setDraft((d) => ({ ...d, ...patch }));
  const clean = (f: BrowseFilters): BrowseFilters =>
    Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '')) as BrowseFilters;

  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onApply(clean({ ...draft, search: draft.search?.trim() }));
        }}
        className="space-y-4"
      >
        <Input label={t('browseWorkers.searchLabel')} placeholder={t('browseWorkers.searchPlaceholder')} value={draft.search ?? ''} onChange={(e) => set({ search: e.target.value })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="text-base font-semibold text-gray-700">{t('browseWorkers.cityLabel')}</span>
            <CityAutocomplete value={draft.city ?? ''} onChange={(city) => set({ city })} placeholder={t('browseWorkers.cityPlaceholder')} />
          </div>
          <Select
            label={t('browseWorkers.skillLabel')}
            value={draft.skill ?? ''}
            onChange={(e) => set({ skill: e.target.value || undefined })}
            options={[{ value: '', label: t('browseWorkers.anySkill') }, ...JOB_CATEGORIES.map((c) => ({ value: c.value, label: lang === 'hi' ? c.labelHi : c.label }))]}
          />
        </div>
        <fieldset>
          <legend className="mb-2 text-base font-semibold text-gray-700">{t('browseWorkers.experienceLabel')}</legend>
          <div className="flex flex-wrap gap-2">
            <Chip selected={draft.experience === undefined} onToggle={() => set({ experience: undefined })}>{t('browseWorkers.anyExperience')}</Chip>
            {EXPERIENCE_STEPS.map((years) => (
              <Chip key={years} selected={draft.experience === years} onToggle={() => set({ experience: years })}>
                {t('browseWorkers.experienceAtLeast', { count: years })}
              </Chip>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" icon={<Search className="h-5 w-5" aria-hidden="true" />} fullWidth className="sm:w-auto">{t('browseWorkers.search')}</Button>
          <Button type="button" variant="ghost" onClick={() => { setDraft({}); onApply({}); }}>{t('browseWorkers.reset')}</Button>
        </div>
      </form>
    </Card>
  );
};

export const BrowseWorkers: React.FC = () => {
  const { t } = useI18n();
  const [filters, setFilters] = useState<BrowseFilters>({});
  const [page, setPage] = useState(1);
  const browse = useBrowseWorkers(filters, page);

  const workers = browse.data?.workers ?? [];
  const totalPages = browse.data?.pagination?.totalPages ?? (workers.length === BROWSE_PAGE_SIZE ? page + 1 : page);

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('browseWorkers.title')} subtitle={t('browseWorkers.subtitle')} backTo="/employer/dashboard" />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        <Filters onApply={(next) => { setFilters(next); setPage(1); }} />
        {browse.isPending && <SkeletonList count={3} />}
        {browse.isError && <ErrorState error={browse.error} title={t('browseWorkers.loadError')} onRetry={() => browse.refetch()} />}
        {browse.isSuccess && workers.length === 0 && (
          <EmptyState icon={Users} title={t('browseWorkers.empty')} description={t('browseWorkers.emptyHint')} action={{ label: t('browseWorkers.emptyAction'), to: '/employer/post-job' }} />
        )}
        {browse.data?.pagination && workers.length > 0 && (
          <p className="text-base text-gray-700" aria-live="polite">{t('browseWorkers.results', { count: browse.data.pagination.total })}</p>
        )}
        {workers.map((worker) => (
          <WorkerCard key={worker.user_id} worker={worker} />
        ))}
        {(page > 1 || totalPages > page) && (
          <nav className="flex items-center justify-between gap-3" aria-label={t('ui.pageOf', { page, total: totalPages })}>
            <Button variant="outline" disabled={page <= 1 || browse.isFetching} onClick={() => setPage((p) => p - 1)}>{t('ui.previous')}</Button>
            <span className="text-base text-gray-700">{t('ui.pageOf', { page, total: totalPages })}</span>
            <Button variant="outline" disabled={page >= totalPages || browse.isFetching} onClick={() => setPage((p) => p + 1)}>{t('ui.next')}</Button>
          </nav>
        )}
      </div>
    </div>
  );
};
