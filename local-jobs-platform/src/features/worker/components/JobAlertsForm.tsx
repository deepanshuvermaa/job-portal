import React, { useState } from 'react';
import { BellRing, Save, X } from 'lucide-react';
import { Button, Chip, Input } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { cn } from '../../../shared/lib/cn';
import CityAutocomplete from '../../../components/shared/CityAutocomplete';
import { JOB_CATEGORIES } from '../../../utils/constants';
import type { JobAlertPrefs } from '../api';

const FREQUENCIES: { value: JobAlertPrefs['frequency']; key: string }[] = [
  { value: 'instant', key: 'jobAlerts.freqInstant' },
  { value: 'daily', key: 'jobAlerts.freqDaily' },
  { value: 'weekly', key: 'jobAlerts.freqWeekly' },
];

const toggle = (list: string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

interface JobAlertsFormProps {
  initial: JobAlertPrefs;
  saving: boolean;
  onSave: (prefs: JobAlertPrefs) => void;
}

export const JobAlertsForm: React.FC<JobAlertsFormProps> = ({ initial, saving, onSave }) => {
  const { t, lang } = useI18n();
  const [prefs, setPrefs] = useState(initial);
  const [cityInputKey, setCityInputKey] = useState(0);
  const set = (patch: Partial<JobAlertPrefs>) => setPrefs((p) => ({ ...p, ...patch }));

  const addCity = (city: string) => {
    const name = city.trim();
    if (name && !prefs.cities.some((c) => c.toLowerCase() === name.toLowerCase())) set({ cities: [...prefs.cities, name] });
    setCityInputKey((k) => k + 1);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    onSave(prefs);
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className="flex items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4">
        <span id="alerts-switch-label" className="flex items-center gap-3 text-lg font-semibold text-gray-900">
          <BellRing className="h-6 w-6 text-primary-600" aria-hidden="true" />
          {t('jobAlerts.switchLabel')}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={prefs.is_active}
          aria-labelledby="alerts-switch-label"
          onClick={() => set({ is_active: !prefs.is_active })}
          className="flex min-h-[44px] items-center gap-3 rounded-full px-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
        >
          <span className="text-base font-semibold text-gray-800">{prefs.is_active ? t('jobAlerts.on') : t('jobAlerts.off')}</span>
          <span className={cn('relative inline-flex h-8 w-14 rounded-full transition-colors', prefs.is_active ? 'bg-primary-600' : 'bg-gray-400')}>
            <span className={cn('absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-transform', prefs.is_active ? 'translate-x-7' : 'translate-x-1')} />
          </span>
        </button>
      </div>
      {!prefs.is_active && <p className="text-base text-gray-700">{t('jobAlerts.offHint')}</p>}

      <fieldset>
        <legend className="mb-2 text-base font-semibold text-gray-800">{t('jobAlerts.categories')}</legend>
        <div className="flex flex-wrap gap-2">
          {JOB_CATEGORIES.map((category) => (
            <Chip
              key={category.value}
              selected={prefs.categories.includes(category.value)}
              onToggle={() => set({ categories: toggle(prefs.categories, category.value) })}
            >
              {lang === 'hi' ? category.labelHi : category.label}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-base font-semibold text-gray-800">{t('jobAlerts.cities')}</legend>
        {prefs.cities.length > 0 && (
          <ul className="mb-3 flex flex-wrap gap-2">
            {prefs.cities.map((city) => (
              <li key={city} className="flex items-center gap-1 rounded-full bg-primary-50 py-1 pl-4 pr-1 text-base font-semibold text-primary-800">
                {city}
                <button
                  type="button"
                  onClick={() => set({ cities: prefs.cities.filter((c) => c !== city) })}
                  aria-label={t('jobAlerts.removeCity', { city })}
                  className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-primary-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <label htmlFor="alerts-add-city" className="mb-1 block text-base text-gray-700">
          {t('jobAlerts.addCity')}
        </label>
        <CityAutocomplete key={cityInputKey} id="alerts-add-city" value="" onChange={addCity} placeholder={t('jobAlerts.addCity')} />
      </fieldset>

      <Input
        label={t('jobAlerts.minSalary')}
        inputMode="numeric"
        value={prefs.min_salary ? String(prefs.min_salary) : ''}
        onChange={(e) => {
          const value = e.target.value.replace(/\D/g, '').slice(0, 7);
          set({ min_salary: value ? Number(value) : null });
        }}
        placeholder="10000"
      />

      <fieldset>
        <legend className="mb-2 text-base font-semibold text-gray-800">{t('jobAlerts.frequency')}</legend>
        <div className="flex flex-wrap gap-2">
          {FREQUENCIES.map((f) => (
            <Chip key={f.value} selected={prefs.frequency === f.value} onToggle={() => set({ frequency: f.value })}>
              {t(f.key)}
            </Chip>
          ))}
        </div>
      </fieldset>

      <Button type="submit" size="xl" fullWidth loading={saving} icon={<Save className="h-5 w-5" aria-hidden="true" />}>
        {t('jobAlerts.save')}
      </Button>
    </form>
  );
};
