import React from 'react';
import { Navigate } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { BUSINESS_TYPES } from '../utils/constants';
import { registerEmployer, type EmployerRegistration } from '../features/auth/api';
import { QuickProfileForm } from '../features/auth/components/QuickProfileForm';
import { useSignup } from '../features/auth/hooks/useSignup';
import { useAuthStrings } from '../features/auth/strings';

/** The DB allows only these `business_type` values; the picked category is kept as `industry`. */
function toBusinessType(value: string): EmployerRegistration['business_type'] {
  if (value === 'contractor' || value === 'other') return value;
  return 'company';
}

/**
 * Employer quick profile: business name, city, optional business type. GST, PAN, address,
 * pincode and the business-proof upload moved to profile completion (S3 report → S4 / Wave 2).
 */
export const EmployerSignup: React.FC = () => {
  const { s, lang } = useAuthStrings();
  const signup = useSignup('employer');

  if (signup.redirect) return <Navigate to={signup.redirect} replace />;

  return (
    <QuickProfileForm
      title={s.employerTitle}
      subtitle={s.employerSubtitle}
      phone={signup.onboarding.phone ?? ''}
      next={signup.onboarding.next}
      name={{
        label: s.businessNameLabel,
        placeholder: s.businessNamePlaceholder,
        requiredError: s.businessNameRequired,
        autoComplete: 'organization',
        maxLength: 150,
      }}
      cityLabel={s.businessCityLabel}
      chips={{
        legend: s.businessTypeLegend,
        options: BUSINESS_TYPES.map((b) => ({ value: b.value, label: lang === 'hi' ? b.labelHi : b.label })),
        max: 1,
      }}
      submit={{ label: s.employerSubmit, icon: <Users className="h-5 w-5" aria-hidden="true" /> }}
      switchRole={{
        label: s.switchToWorker,
        icon: <Search className="h-4 w-4" aria-hidden="true" />,
        onClick: () => signup.switchTo('worker'),
      }}
      submitting={signup.submitting}
      error={signup.error}
      onSubmit={({ name, city, picks }) =>
        void signup.submit((firebaseToken) =>
          registerEmployer({
            firebaseToken,
            business_name: name,
            city,
            ...(picks[0] ? { business_type: toBusinessType(picks[0]), industry: picks[0] } : {}),
            ...signup.consent,
          })
        )
      }
    />
  );
};
