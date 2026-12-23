import React from 'react';
import toast from 'react-hot-toast';
import { ProfilePhotoUpload } from '../../../components/shared/ProfilePhotoUpload';
import { useI18n } from '../../../shared/lib/i18n';
import { formatINR } from '../../../shared/lib/format';
import { JOB_CATEGORIES, WORKER_SKILLS_MAX } from '../../../utils/constants';
import { AutosaveInput } from '../../profile/components/AutosaveInput';
import { ChoiceSection } from '../../profile/components/ChoiceSection';
import { SectionCard } from '../../profile/components/SectionCard';
import { VerifyId } from '../../profile/components/VerifyId';
import { VoiceIntro } from '../../profile/components/VoiceIntro';
import { useAutosave } from '../../profile/useAutosave';
import { useUploadWorkerPhoto, type WorkerProfile } from '../api';
import {
  EXPERIENCE_BANDS,
  JOINING_CHOICES,
  LANGUAGES,
  PAY_PRESETS,
  SHIFTS,
  digitsOnly,
  parsePay,
  validateField,
  validatePay,
  type WorkerTextField,
} from '../profileForm';

const one = (value: string | null | undefined) => (value ? [value] : []);

/** Every section saves by itself when it changes (see useAutosave); there is no Save button. */
export const WorkerProfileForm: React.FC<{ profile: WorkerProfile }> = ({ profile }) => {
  const { t, lang } = useI18n();
  const save = useAutosave('worker');
  const uploadPhoto = useUploadWorkerPhoto();
  const options = (keys: readonly string[], prefix: string) => keys.map((key) => ({ value: key, label: t(`${prefix}.${key}`) }));

  const onPhoto = async (file: File) => {
    await uploadPhoto.mutateAsync(file);
    toast.success(t('profile.saved'), { id: 'profile-saved' });
  };

  const text = (field: WorkerTextField, label: string, extra: Partial<React.ComponentProps<typeof AutosaveInput>> = {}) => (
    <AutosaveInput
      field={field}
      label={label}
      value={profile[field] ?? ''}
      validate={(value) => validateField(field, value)}
      onCommit={(value) => save({ [field]: value })}
      {...extra}
    />
  );

  return (
    <div className="space-y-4">
      <SectionCard id="photo" hint={t('profile.photoHint')}>
        <ProfilePhotoUpload currentPhotoUrl={profile.photo_url ?? undefined} onUpload={onPhoto} label={t('workerProfile.photo')} />
      </SectionCard>
      <ChoiceSection
        id="skills"
        title={t('workerProfile.skills')}
        multiple
        options={JOB_CATEGORIES.map((category) => ({ value: category.value, label: lang === 'hi' ? category.labelHi : category.label }))}
        value={profile.skills ?? []}
        limit={{ max: WORKER_SKILLS_MAX, hint: t('workerProfile.skillsLimit', { count: WORKER_SKILLS_MAX }), hit: t('workerProfile.skillsLimitHit', { count: WORKER_SKILLS_MAX }) }}
        onChange={(skills) => save({ skills })}
      />
      <ChoiceSection
        id="experience"
        title={t('profile.experience.title')}
        options={options(EXPERIENCE_BANDS, 'profile.experience')}
        value={one(profile.experience_band)}
        onChange={([band]) => save({ experience_band: band ?? null })}
      />
      <ChoiceSection
        id="minimum_salary"
        title={t('profile.pay.title')}
        hint={t('profile.pay.hint')}
        options={PAY_PRESETS.map((amount) => ({ value: String(amount), label: formatINR(amount) }))}
        value={one(profile.minimum_salary ? String(profile.minimum_salary) : null)}
        onChange={([amount]) => save({ minimum_salary: amount ? Number(amount) : null })}
      >
        <AutosaveInput
          field="pay_exact"
          label={t('profile.pay.exact')}
          value={profile.minimum_salary ? String(profile.minimum_salary) : ''}
          inputMode="numeric"
          filter={digitsOnly(8)}
          validate={validatePay}
          onCommit={(value) => save({ minimum_salary: parsePay(value) })}
        />
      </ChoiceSection>
      <ChoiceSection
        id="joining"
        title={t('profile.joining.title')}
        options={options(JOINING_CHOICES, 'profile.joining')}
        value={one(profile.joining_days)}
        onChange={([days]) => save({ joining_days: days ?? null })}
      />
      <ChoiceSection
        id="shift"
        title={t('profile.shift.title')}
        options={options(SHIFTS, 'profile.shift')}
        value={one(profile.shift)}
        onChange={([shift]) => save({ shift: shift ?? null })}
      />
      <ChoiceSection
        id="languages"
        title={t('profile.languages.title')}
        hint={t('profile.languages.hint')}
        multiple
        options={options(LANGUAGES, 'profile.languages')}
        value={profile.languages ?? []}
        onChange={(languages) => save({ languages })}
      />
      <SectionCard id="locality_section" title={t('profile.locality.title')} hint={t('profile.locality.hint')}>
        {text('locality', t('profile.locality.label'), { placeholder: t('profile.locality.placeholder'), maxLength: 100 })}
      </SectionCard>
      <VerifyId profile={profile} />
      <VoiceIntro url={profile.voice_intro_url} />
      <SectionCard id="basics" title={t('profile.basics.title')}>
        {text('full_name', t('workerProfile.fullName'), { required: true, autoComplete: 'name', maxLength: 100 })}
        {text('contact_phone', t('workerProfile.phone'), { required: true, type: 'tel', inputMode: 'numeric', autoComplete: 'tel-national', filter: digitsOnly(10) })}
        {text('city', t('workerProfile.city'), { required: true, maxLength: 100 })}
        {text('state', t('workerProfile.state'), { required: true, maxLength: 100 })}
      </SectionCard>
      <SectionCard id="more" title={t('profile.more.title')}>
        {text('pincode', t('workerProfile.pincode'), { inputMode: 'numeric', filter: digitsOnly(6) })}
        {text('address', t('workerProfile.address'), { multiline: true, maxLength: 300 })}
        {text('bio', t('workerProfile.bio'), { multiline: true, maxLength: 1000 })}
      </SectionCard>
    </div>
  );
};
