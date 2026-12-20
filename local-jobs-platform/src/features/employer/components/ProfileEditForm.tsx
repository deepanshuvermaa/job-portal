import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { CheckCircle2 } from 'lucide-react';
import { FileUpload } from '../../../components/shared/FileUpload';
import { ProfilePhotoUpload } from '../../../components/shared/ProfilePhotoUpload';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useI18n } from '../../../shared/lib/i18n';
import { BUSINESS_TYPES } from '../../../utils/constants';
import { AutosaveInput } from '../../profile/components/AutosaveInput';
import { ChoiceSection } from '../../profile/components/ChoiceSection';
import { SectionCard } from '../../profile/components/SectionCard';
import { useAutosave } from '../../profile/useAutosave';
import { useUploadEmployerDocument, type EmployerProfile } from '../api';
import { validateField, type ProfileField } from '../profileForm';

const digits = (max: number) => (text: string) => text.replace(/\D/g, '').slice(0, max);
const upper = (text: string) => text.toUpperCase();
const FIVE_MB = 5 * 1024 * 1024;

/** Every section saves by itself when it changes (see useAutosave); there is no Save button. */
export const ProfileEditForm: React.FC<{ profile: EmployerProfile }> = ({ profile }) => {
  const { t, lang } = useI18n();
  const save = useAutosave('employer');
  const upload = useUploadEmployerDocument();
  const [proofSent, setProofSent] = useState(false);
  const hasProof = Boolean(profile.business_license_url || profile.gst_certificate_url);

  const text = (field: ProfileField, label: string, extra: Partial<React.ComponentProps<typeof AutosaveInput>> = {}) => (
    <AutosaveInput
      field={field}
      label={label}
      value={String(profile[field] ?? '')}
      validate={(value) => validateField(field, value)}
      onCommit={(value) => save({ [field]: value })}
      {...extra}
    />
  );

  const sendDocument = (kind: string, done: string, file: File) =>
    upload.mutate(
      { kind, file },
      {
        onSuccess: () => toast.success(done, { id: 'profile-saved' }),
        onError: (error) => toast.error(apiErrorMessage(error, t)),
      },
    );

  const uploadLogo = async (file: File) => {
    await upload.mutateAsync({ kind: 'business_logo', file });
    toast.success(t('employerProfile.logoUploaded'), { id: 'profile-saved' });
  };

  return (
    <div className="space-y-4">
      <SectionCard id="logo" hint={t('profile.employer.logoHint')}>
        <ProfilePhotoUpload currentPhotoUrl={profile.company_logo_url || profile.profile_photo_url} onUpload={uploadLogo} label={t('employerProfile.logo')} />
      </SectionCard>
      <SectionCard id="business" title={t('profile.employer.businessTitle')}>
        {text('business_name', t('employerProfile.businessName'), { required: true, maxLength: 150 })}
        {text('contact_person', t('employerProfile.contactPerson'), { maxLength: 100 })}
        {text('contact_phone', t('employerProfile.contactPhone'), { required: true, type: 'tel', inputMode: 'numeric', filter: digits(10), placeholder: '9876543210' })}
        {text('industry', t('employerProfile.industry'), { placeholder: t('employerProfile.industryPlaceholder'), maxLength: 100 })}
        {text('employee_count', t('employerProfile.employees'), { placeholder: t('employerProfile.employeesPlaceholder'), maxLength: 50 })}
        {text('description', t('employerProfile.description'), { multiline: true, placeholder: t('employerProfile.descriptionPlaceholder'), maxLength: 2000 })}
      </SectionCard>
      <ChoiceSection
        id="business_type"
        title={t('employerProfile.businessType')}
        options={BUSINESS_TYPES.map((type) => ({ value: type.value, label: lang === 'hi' ? type.labelHi : type.label }))}
        value={profile.business_type ? [profile.business_type] : []}
        onChange={([type]) => save({ business_type: type ?? null })}
      />
      <SectionCard id="location" title={t('profile.employer.locationTitle')}>
        {text('city', t('employerProfile.city'), { required: true, maxLength: 100 })}
        {text('state', t('employerProfile.state'), { maxLength: 100 })}
        {text('locality', t('profile.locality.label'), { placeholder: t('profile.locality.placeholder'), maxLength: 100 })}
        {text('pincode', t('employerProfile.pincode'), { inputMode: 'numeric', filter: digits(6) })}
        {text('address', t('employerProfile.address'), { multiline: true, maxLength: 300 })}
      </SectionCard>
      <SectionCard id="tax" title={t('profile.employer.taxTitle')} hint={t('profile.employer.taxHint')}>
        {text('gst_number', t('employerProfile.gst'), { placeholder: '22AAAAA0000A1Z5', filter: upper, maxLength: 15 })}
        {text('pan_number', t('employerProfile.pan'), { placeholder: 'ABCDE1234F', filter: upper, maxLength: 10 })}
        {profile.verification_status === 'approved' && <p className="text-base font-medium text-amber-900">{t('profile.employer.reviewNote')}</p>}
      </SectionCard>
      <SectionCard id="business_proof" title={t('profile.employer.proofTitle')} hint={t('profile.employer.proofHint')}>
        {hasProof && (
          <p className="flex items-center gap-2 text-base font-medium text-green-800">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            {t('profile.employer.proofUploaded')}
          </p>
        )}
        <FileUpload
          accept="image/*,.pdf"
          maxSize={FIVE_MB}
          onFileSelect={(file) => {
            setProofSent(true);
            sendDocument('business_license', t('profile.employer.proofUploaded'), file);
          }}
          loading={upload.isPending && upload.variables?.kind === 'business_license'}
          uploadedUrl={proofSent && !upload.isPending && !upload.isError ? 'uploaded' : undefined}
        />
      </SectionCard>
      <SectionCard id="visiting_card" title={t('profile.employer.docsTitle')} hint={t('employerProfile.visitingCardHint')}>
        <FileUpload
          accept="image/*"
          maxSize={FIVE_MB}
          onFileSelect={(file) => sendDocument('visiting_card', t('employerProfile.cardUploaded'), file)}
          loading={upload.isPending && upload.variables?.kind === 'visiting_card'}
          uploadedUrl={profile.visiting_card_url}
        />
      </SectionCard>
    </div>
  );
};
