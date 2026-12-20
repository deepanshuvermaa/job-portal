import React from 'react';
import { Briefcase, Building2, CalendarDays, Clock, GraduationCap, MapPin, Star, Tag, User, Users, Wrench, Zap } from 'lucide-react';
import { Card } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import type { Job, JobEmployer } from '../api';
import { jobTypeLabel, optionLabel } from '../optionLabel';
import { BUSINESS_TYPES, DEPARTMENTS, GENDER_OPTIONS, PERKS_BENEFITS, QUALIFICATION_OPTIONS } from '../../../utils/constants';


const Row: React.FC<{ icon: React.ReactNode; label: string; value: React.ReactNode }> = ({ icon, label, value }) => (
  <div className="flex items-start gap-3 py-2.5">
    <span className="mt-0.5 text-primary-600 shrink-0" aria-hidden="true">{icon}</span>
    <div className="min-w-0">
      <p className="text-base text-gray-600">{label}</p>
      <div className="text-base font-medium text-gray-900 break-words">{value}</div>
    </div>
  </div>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <Card>
    <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
    <div className="mt-1 divide-y divide-gray-100">{children}</div>
  </Card>
);

export const JobHighlights: React.FC<{ job: Job }> = ({ job }) => {
  const { t, lang } = useI18n();
  const department = optionLabel(DEPARTMENTS, job.department, lang);
  const assets = Array.isArray(job.assets_required) ? job.assets_required.join(', ') : job.assets_required;
  const skills = job.required_skills ?? [];
  return (
    <Section title={t('jobDetails.highlights')}>
      {job.incentives && <Row icon={<Zap size={18} />} label={t('jobDetails.incentives')} value={job.incentives} />}
      {skills.length > 0 && (
        <Row
          icon={<Wrench size={18} />}
          label={t('jobDetails.skills')}
          value={
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {skills.map((skill) => (
                <li key={skill} className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-base font-medium text-gray-800">{skill}</li>
              ))}
            </ul>
          }
        />
      )}
      {assets && <Row icon={<Tag size={18} />} label={t('jobDetails.assets')} value={assets} />}
      {job.working_hours && <Row icon={<Clock size={18} />} label={t('jobDetails.hours')} value={job.working_hours} />}
      {job.working_days && <Row icon={<CalendarDays size={18} />} label={t('jobDetails.days')} value={job.working_days} />}
      {department && <Row icon={<Briefcase size={18} />} label={t('jobDetails.department')} value={department} />}
      {(job.role_title || job.job_type) && <Row icon={<Tag size={18} />} label={t('jobDetails.role')} value={job.role_title || jobTypeLabel(job.job_type, lang)} />}
      {(job.vacancies ?? 0) > 0 && <Row icon={<Users size={18} />} label={t('jobDetails.vacancies')} value={job.vacancies} />}
    </Section>
  );
};

export const JobRequirements: React.FC<{ job: Job }> = ({ job }) => {
  const { t, lang } = useI18n();
  const qualification = optionLabel(QUALIFICATION_OPTIONS, job.education_required || job.qualification, lang);
  const gender = optionLabel(GENDER_OPTIONS, job.gender_preference || job.gender, lang);
  const age =
    job.min_age && job.max_age
      ? t('jobDetails.ageRange', { min: job.min_age, max: job.max_age })
      : job.min_age
        ? t('jobDetails.ageMin', { min: job.min_age })
        : job.max_age
          ? t('jobDetails.ageMax', { max: job.max_age })
          : null;
  const hasExperience = job.experience_required !== null && job.experience_required !== undefined;
  if (!age && !qualification && !gender && !hasExperience) return null;
  return (
    <Section title={t('jobDetails.requirements')}>
      {age && <Row icon={<User size={18} />} label={t('jobDetails.age')} value={age} />}
      {qualification && <Row icon={<GraduationCap size={18} />} label={t('jobDetails.qualification')} value={qualification} />}
      {gender && <Row icon={<Users size={18} />} label={t('jobDetails.gender')} value={gender} />}
      {hasExperience && (
        <Row
          icon={<Briefcase size={18} />}
          label={t('jobDetails.experience')}
          value={job.experience_required === 0 ? t('jobDetails.fresher') : t('jobDetails.experienceYears', { count: job.experience_required ?? 0 })}
        />
      )}
    </Section>
  );
};

export const JobPerks: React.FC<{ job: Job }> = ({ job }) => {
  const { t, lang } = useI18n();
  const values = job.benefits || job.perks_benefits || [];
  if (values.length === 0) return null;
  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-900">{t('jobDetails.perks')}</h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {values.map((value) => (
          <li key={value} className="rounded-full border border-green-200 bg-green-50 px-3 py-1.5 text-base font-medium text-green-900">
            {optionLabel(PERKS_BENEFITS, value, lang)}
          </li>
        ))}
      </ul>
    </Card>
  );
};

export const EmployerInfo: React.FC<{ job: Job; employer: JobEmployer }> = ({ job, employer }) => {
  const { t, lang } = useI18n();
  const contactPerson = employer.contact_person || job.contact_person;
  return (
    <Section title={t('jobDetails.company')}>
      {employer.business_name && <Row icon={<Building2 size={18} />} label={t('jobDetails.businessName')} value={employer.business_name} />}
      {employer.business_type && (
        <Row icon={<Briefcase size={18} />} label={t('jobDetails.businessType')} value={optionLabel(BUSINESS_TYPES, employer.business_type, lang)} />
      )}
      {employer.industry && <Row icon={<Tag size={18} />} label={t('jobDetails.industry')} value={employer.industry} />}
      {(employer.city || job.city) && <Row icon={<MapPin size={18} />} label={t('jobDetails.city')} value={employer.city || job.city} />}
      {(employer.address || job.location) && <Row icon={<MapPin size={18} />} label={t('jobDetails.address')} value={employer.address || job.location} />}
      {employer.employee_count && <Row icon={<Users size={18} />} label={t('jobDetails.employees')} value={employer.employee_count} />}
      {(employer.average_rating ?? 0) > 0 && (
        <Row icon={<Star size={18} />} label={t('jobDetails.rating')} value={Number(employer.average_rating).toFixed(1)} />
      )}
      {contactPerson && <Row icon={<User size={18} />} label={t('jobDetails.contactPerson')} value={contactPerson} />}
      <p className="pt-3 text-base text-gray-700">{t('jobDetails.contactHidden')}</p>
    </Section>
  );
};
