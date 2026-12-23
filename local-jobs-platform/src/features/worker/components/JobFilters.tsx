import React, { useState } from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';
import { Button, Card, Chip, Input, Select, VoiceSearchButton } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import CityAutocomplete from '../../../components/shared/CityAutocomplete';
import { JOB_CATEGORIES, QUALIFICATION_OPTIONS, WORK_TYPES } from '../../../utils/constants';
import { RadiusChips } from '../../jobs/components/RadiusChips';
import type { JobSearchFilters } from '../../jobs/api';

/** Years of experience the worker has; the API shows jobs needing this much or less. */
const EXPERIENCE_STEPS = [0, 1, 2, 5];

interface JobFiltersProps {
  initial?: JobSearchFilters;
  showKeyword?: boolean;
  onApply: (filters: JobSearchFilters) => void;
}

/** Drops empty values so the query key and URL only carry what the user chose. */
function cleanFilters(filters: JobSearchFilters): JobSearchFilters {
  return Object.fromEntries(
    Object.entries(filters).filter(([, v]) => v !== undefined && v !== '' && v !== false && !Number.isNaN(v))
  ) as JobSearchFilters;
}

export const JobFilters: React.FC<JobFiltersProps> = ({ initial = {}, showKeyword = false, onApply }) => {
  const { t, lang } = useI18n();
  const [draft, setDraft] = useState<JobSearchFilters>(initial);
  const [moreOpen, setMoreOpen] = useState(false);
  const set = (patch: JobSearchFilters) => setDraft((d) => ({ ...d, ...patch }));
  // The quick controls (job type, radius) search on change; the rest wait for the search button (QW-10).
  const applyNow = (patch: JobSearchFilters) => {
    set(patch);
    onApply(cleanFilters({ ...draft, ...patch, keyword: draft.keyword?.trim() }));
  };
  const label = (o: { label: string; labelHi: string }) => (lang === 'hi' ? o.labelHi : o.label);

  return (
    <Card>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onApply(cleanFilters({ ...draft, keyword: draft.keyword?.trim() }));
        }}
      >
        {showKeyword && (
          <Input
            label={t('jobSearch.keyword')}
            placeholder={t('jobSearch.keywordPlaceholder')}
            value={draft.keyword ?? ''}
            onChange={(e) => set({ keyword: e.target.value })}
            trailing={<VoiceSearchButton lang={lang} label={t('jobSearch.speak')} onText={(keyword) => set({ keyword })} />}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="job-filter-city" className="text-base font-semibold text-gray-800">
              {t('jobSearch.city')}
            </label>
            <CityAutocomplete id="job-filter-city" value={draft.city ?? ''} onChange={(city) => set(city ? { city } : { city, radius_km: undefined })} placeholder={t('jobSearch.cityPlaceholder')} />
          </div>
          <Select
            label={t('jobSearch.category')}
            value={draft.category ?? ''}
            onChange={(e) => applyNow({ category: e.target.value || undefined })}
            options={[{ value: '', label: t('jobSearch.anyCategory') }, ...JOB_CATEGORIES.map((c) => ({ value: c.value, label: label(c) }))]}
          />
        </div>
        {draft.city && (
          <RadiusChips
            value={draft.radius_km}
            onChange={(radius_km) => applyNow({ radius_km })}
          />
        )}
        <button
          type="button"
          onClick={() => setMoreOpen((open) => !open)}
          aria-expanded={moreOpen}
          aria-controls="job-filters-more"
          className="inline-flex min-h-[44px] items-center gap-2 text-base font-semibold text-primary-700"
        >
          <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
          {t('jobSearch.filters')}
        </button>
        {moreOpen && (
          <div id="job-filters-more" className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label={t('jobSearch.employmentType')}
                value={draft.employment_type ?? ''}
                onChange={(e) => set({ employment_type: e.target.value || undefined })}
                options={[{ value: '', label: t('jobSearch.anyEmploymentType') }, ...WORK_TYPES.map((w) => ({ value: w.value, label: label(w) }))]}
              />
              <Select
                label={t('jobSearch.qualification')}
                value={draft.qualification ?? ''}
                onChange={(e) => set({ qualification: e.target.value || undefined })}
                options={[
                  { value: '', label: t('jobSearch.anyQualification') },
                  ...QUALIFICATION_OPTIONS.filter((q) => q.value !== 'any').map((q) => ({ value: q.value, label: label(q) })),
                ]}
              />
            </div>
            <fieldset>
              <legend className="mb-2 text-base font-semibold text-gray-800">{t('jobSearch.experience')}</legend>
              <div className="flex flex-wrap gap-2">
                <Chip selected={draft.experience_level === undefined} onToggle={() => set({ experience_level: undefined })}>
                  {t('jobSearch.anyExperience')}
                </Chip>
                {EXPERIENCE_STEPS.map((years) => (
                  <Chip key={years} selected={draft.experience_level === years} onToggle={() => set({ experience_level: years })}>
                    {years === 0 ? t('jobSearch.experienceNone') : t('jobSearch.experienceYears', { count: years })}
                  </Chip>
                ))}
              </div>
            </fieldset>
            <Input
              label={t('jobSearch.minSalary')}
              inputMode="numeric"
              value={draft.min_salary ?? ''}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '');
                set({ min_salary: digits ? Number(digits) : undefined });
              }}
              placeholder="10000"
            />
            <Chip selected={Boolean(draft.is_remote)} onToggle={(next) => set({ is_remote: next || undefined })}>
              {t('jobSearch.remote')}
            </Chip>
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" fullWidth className="sm:w-auto" icon={<Search className="h-5 w-5" aria-hidden="true" />}>
            {t('jobSearch.search')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setDraft({});
              onApply({});
            }}
          >
            {t('jobSearch.clear')}
          </Button>
        </div>
      </form>
    </Card>
  );
};
