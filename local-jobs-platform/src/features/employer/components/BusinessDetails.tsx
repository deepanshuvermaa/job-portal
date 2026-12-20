import React from 'react';
import { Phone } from 'lucide-react';
import { Card } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { BUSINESS_TYPES } from '../../../utils/constants';
import { optionLabel } from '../../jobs/optionLabel';
import { EmployerDocuments } from '../../admin/components/Documents';
import type { EmployerProfile } from '../api';

const Detail: React.FC<{ label: string; value?: React.ReactNode }> = ({ label, value }) => {
  const { t } = useI18n();
  return (
    <div>
      <dt className="text-base text-gray-600">{label}</dt>
      <dd className="text-base font-medium text-gray-900">{value || t('employerProfile.notSet')}</dd>
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="border-t border-gray-100 pt-4 first:border-t-0 first:pt-0">
    <h2 className="mb-3 text-lg font-semibold text-gray-900">{title}</h2>
    {children}
  </section>
);

export const BusinessDetails: React.FC<{ profile: EmployerProfile }> = ({ profile }) => {
  const { t, lang } = useI18n();
  const place = [profile.locality, profile.city, profile.state].filter(Boolean).join(', ');
  return (
    <Card className="space-y-4">
      <Section title={t('employerProfile.business')}>
        <dl className="grid grid-cols-2 gap-4">
          <Detail label={t('employerProfile.businessType')} value={optionLabel(BUSINESS_TYPES, profile.business_type, lang)} />
          <Detail label={t('employerProfile.industry')} value={profile.industry} />
          <Detail label={t('employerProfile.employees')} value={profile.employee_count} />
          <Detail label={t('employerProfile.contactPerson')} value={profile.contact_person} />
        </dl>
      </Section>
      {profile.description && (
        <Section title={t('employerProfile.about')}>
          <p className="text-base text-gray-800">{profile.description}</p>
        </Section>
      )}
      <Section title={t('employerProfile.address')}>
        <p className="text-base text-gray-800">{profile.address || t('employerProfile.notSet')}</p>
        {place && <p className="text-base text-gray-800">{[place, profile.pincode].filter(Boolean).join(' - ')}</p>}
      </Section>
      <Section title={t('employerProfile.contact')}>
        <p className="flex items-center gap-2 text-base text-gray-800">
          <Phone className="h-5 w-5 text-gray-500" aria-hidden="true" />
          {t('employerProfile.primaryPhone', { phone: profile.user?.phone || profile.contact_phone || t('employerProfile.notSet') })}
        </p>
      </Section>
      {(profile.gst_number || profile.pan_number) && (
        <Section title={t('employerProfile.tax')}>
          <dl className="grid grid-cols-2 gap-4">
            {profile.gst_number && <Detail label={t('employerProfile.gst')} value={<span className="font-mono">{profile.gst_number}</span>} />}
            {profile.pan_number && <Detail label={t('employerProfile.pan')} value={<span className="font-mono">{profile.pan_number}</span>} />}
          </dl>
        </Section>
      )}
      <EmployerDocuments employer={profile} />
      <Section title={t('employerProfile.ratings')}>
        <dl className="grid grid-cols-3 gap-4">
          <Detail label={t('employerProfile.averageRating')} value={String(profile.average_rating ?? 0)} />
          <Detail label={t('employerProfile.totalRatings')} value={String(profile.total_ratings ?? 0)} />
          <Detail label={t('employerProfile.totalHires')} value={String(profile.total_hires ?? 0)} />
        </dl>
      </Section>
    </Card>
  );
};
