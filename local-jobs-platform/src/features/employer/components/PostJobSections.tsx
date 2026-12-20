import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Chip, Input, Select, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import type { Language } from '../../../types';
import {
  DEPARTMENTS,
  EXPERIENCE_LEVELS,
  GENDER_OPTIONS,
  JOB_CATEGORIES,
  PERKS_BENEFITS,
  QUALIFICATION_OPTIONS,
  SALARY_TYPES,
  WORK_TYPES,
} from '../../../utils/constants';
import { POST_JOB_LIMITS, type PostJobErrors, type PostJobForm } from '../postJobForm';

export interface SectionProps {
  form: PostJobForm;
  errors: PostJobErrors;
  set: <K extends keyof PostJobForm>(field: K, value: PostJobForm[K]) => void;
}

type Option = { value: string; label: string; labelHi: string };
const options = (list: Option[], lang: Language) => list.map((o) => ({ value: o.value, label: lang === 'hi' ? o.labelHi : o.label }));
const digits = (value: string) => value.replace(/\D/g, '');

/** "N characters left", shown only when the limit is close, so a long text is not cut off unnoticed. */
const charsLeft = (value: string, max: number, t: (key: string, vars?: Record<string, number>) => string) =>
  max - value.length <= max / 5 ? t('postJob.charsLeft', { count: max - value.length }) : undefined;

export const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <fieldset className="space-y-4 border-t border-gray-100 pt-5 first:border-t-0 first:pt-0">
    <legend className="mb-1 text-lg font-semibold text-gray-900">{title}</legend>
    {children}
  </fieldset>
);

export const BasicsSection: React.FC<SectionProps> = ({ form, errors, set }) => {
  const { t, lang } = useI18n();
  return (
    <Section title={t('postJob.basics')}>
      <Input id="post-title" label={t('postJob.jobTitle')} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder={t('postJob.jobTitlePlaceholder')} error={errors.title && t(errors.title)} helperText={charsLeft(form.title, POST_JOB_LIMITS.titleMax, t)} maxLength={POST_JOB_LIMITS.titleMax} required />
      <Select
        id="post-job_type"
        label={t('postJob.category')}
        value={form.job_type}
        onChange={(e) => set('job_type', e.target.value)}
        options={[{ value: '', label: t('postJob.chooseCategory') }, ...options(JOB_CATEGORIES, lang)]}
        error={errors.job_type && t(errors.job_type)}
        required
      />
      <Textarea
        id="post-description"
        label={t('postJob.description')}
        value={form.description}
        onChange={(e) => set('description', e.target.value)}
        placeholder={t('postJob.descriptionPlaceholder')}
        rows={4}
        maxLength={POST_JOB_LIMITS.descriptionMax}
        helperText={charsLeft(form.description, POST_JOB_LIMITS.descriptionMax, t)}
        error={errors.description && t(errors.description)}
        required
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select label={t('postJob.department')} value={form.department} onChange={(e) => set('department', e.target.value)} options={[{ value: '', label: t('postJob.chooseDepartment') }, ...options(DEPARTMENTS, lang)]} />
        <Input label={t('postJob.role')} value={form.role} onChange={(e) => set('role', e.target.value)} placeholder={t('postJob.rolePlaceholder')} />
      </div>
      <Select label={t('postJob.workType')} value={form.employment_type} onChange={(e) => set('employment_type', e.target.value)} options={options(WORK_TYPES, lang)} />
    </Section>
  );
};

export const LocationSection: React.FC<SectionProps> = ({ form, errors, set }) => {
  const { t } = useI18n();
  return (
    <Section title={t('postJob.location')}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input id="post-city" label={t('postJob.city')} value={form.city} onChange={(e) => set('city', e.target.value)} placeholder={t('postJob.cityPlaceholder')} error={errors.city && t(errors.city)} maxLength={100} required />
        <Input label={t('postJob.area')} value={form.location} onChange={(e) => set('location', e.target.value)} placeholder={t('postJob.areaPlaceholder')} />
      </div>
    </Section>
  );
};

export const PaySection: React.FC<SectionProps> = ({ form, errors, set }) => {
  const { t, lang } = useI18n();
  return (
    <Section title={t('postJob.pay')}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Input id="post-salary_min" label={t('postJob.minSalary')} inputMode="numeric" value={form.salary_min} onChange={(e) => set('salary_min', digits(e.target.value))} placeholder="10000" error={errors.salary_min && t(errors.salary_min)} />
        <Input id="post-salary_max" label={t('postJob.maxSalary')} inputMode="numeric" value={form.salary_max} onChange={(e) => set('salary_max', digits(e.target.value))} placeholder="15000" error={errors.salary_max && t(errors.salary_max)} />
        <Select label={t('postJob.salaryType')} value={form.salary_type} onChange={(e) => set('salary_type', e.target.value)} options={options(SALARY_TYPES, lang)} />
      </div>
      <Input label={t('postJob.incentives')} value={form.incentives} onChange={(e) => set('incentives', e.target.value)} placeholder={t('postJob.incentivesPlaceholder')} />
    </Section>
  );
};

export const ScheduleSection: React.FC<SectionProps> = ({ form, set }) => {
  const { t } = useI18n();
  return (
    <Section title={t('postJob.schedule')}>
      <Input label={t('postJob.hours')} value={form.working_hours} onChange={(e) => set('working_hours', e.target.value)} placeholder={t('postJob.hoursPlaceholder')} />
      <Input label={t('postJob.days')} value={form.working_days} onChange={(e) => set('working_days', e.target.value)} placeholder={t('postJob.daysPlaceholder')} />
    </Section>
  );
};

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

export const SkillsPerksSection: React.FC<SectionProps> = ({ form, set }) => {
  const { t, lang } = useI18n();
  const [customPerk, setCustomPerk] = useState('');
  const customPerks = form.perks.filter((p) => p.startsWith('custom:')).map((p) => p.slice('custom:'.length));
  const addCustomPerk = () => {
    const value = customPerk.trim();
    if (value && !customPerks.includes(value)) set('perks', [...form.perks, `custom:${value}`]);
    setCustomPerk('');
  };

  return (
    <Section title={t('postJob.skillsPerks')}>
      <div>
        <p className="mb-2 text-base font-semibold text-gray-800">{t('postJob.skills')}</p>
        <div className="flex flex-wrap gap-2">
          {JOB_CATEGORIES.map((c) => (
            <Chip key={c.value} selected={form.required_skills.includes(c.value)} onToggle={() => set('required_skills', toggle(form.required_skills, c.value))}>
              {lang === 'hi' ? c.labelHi : c.label}
            </Chip>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 text-base font-semibold text-gray-800">{t('postJob.perks')}</p>
        <div className="flex flex-wrap gap-2">
          {PERKS_BENEFITS.map((p) => (
            <Chip key={p.value} selected={form.perks.includes(p.value)} onToggle={() => set('perks', toggle(form.perks, p.value))}>
              {lang === 'hi' ? p.labelHi : p.label}
            </Chip>
          ))}
          {customPerks.map((perk) => (
            <span key={perk} className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-primary-600 bg-primary-50 pl-4 pr-1 text-base font-medium text-primary-800">
              {perk}
              <button
                type="button"
                onClick={() => set('perks', form.perks.filter((v) => v !== `custom:${perk}`))}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-primary-100"
                aria-label={t('postJob.removePerk', { perk })}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
        <div className="mt-3 flex items-end gap-2">
          <Input
            label={t('postJob.customPerk')}
            value={customPerk}
            onChange={(e) => setCustomPerk(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomPerk();
              }
            }}
            placeholder={t('postJob.customPerkPlaceholder')}
          />
          <Button type="button" variant="secondary" onClick={addCustomPerk} icon={<Plus className="h-4 w-4" aria-hidden="true" />}>
            {t('postJob.addPerk')}
          </Button>
        </div>
      </div>
    </Section>
  );
};

export const RequirementsSection: React.FC<SectionProps> = ({ form, errors, set }) => {
  const { t, lang } = useI18n();
  return (
    <Section title={t('postJob.requirements')}>
      <div className="grid grid-cols-2 gap-4">
        <Input id="post-min_age" label={t('postJob.minAge')} inputMode="numeric" value={form.min_age} onChange={(e) => set('min_age', digits(e.target.value).slice(0, 2))} placeholder="18" error={errors.min_age && t(errors.min_age)} />
        <Input id="post-max_age" label={t('postJob.maxAge')} inputMode="numeric" value={form.max_age} onChange={(e) => set('max_age', digits(e.target.value).slice(0, 2))} placeholder="45" error={errors.max_age && t(errors.max_age)} />
      </div>
      <Select label={t('postJob.qualification')} value={form.qualification} onChange={(e) => set('qualification', e.target.value)} options={options(QUALIFICATION_OPTIONS, lang)} />
      <Select label={t('postJob.gender')} value={form.gender_preference} onChange={(e) => set('gender_preference', e.target.value)} options={options(GENDER_OPTIONS, lang)} />
      <Select label={t('postJob.experience')} value={form.experience_required} onChange={(e) => set('experience_required', e.target.value)} options={options(EXPERIENCE_LEVELS, lang)} />
    </Section>
  );
};

export const ContactSection: React.FC<SectionProps> = ({ form, set }) => {
  const { t } = useI18n();
  return (
    <Section title={t('postJob.contact')}>
      <Input label={t('postJob.contactPerson')} value={form.contact_person} onChange={(e) => set('contact_person', e.target.value)} placeholder={t('postJob.contactPersonPlaceholder')} />
      <Input label={t('postJob.interviewLocation')} value={form.interview_location} onChange={(e) => set('interview_location', e.target.value)} placeholder={t('postJob.interviewLocationPlaceholder')} />
    </Section>
  );
};
