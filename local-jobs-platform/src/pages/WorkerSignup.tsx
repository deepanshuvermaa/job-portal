import React from 'react';
import { Navigate } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { JOB_CATEGORIES, WORKER_SKILLS_MAX } from '../utils/constants';
import { registerWorker } from '../features/auth/api';
import { QuickProfileForm } from '../features/auth/components/QuickProfileForm';
import { useSignup } from '../features/auth/hooks/useSignup';
import { useAuthStrings } from '../features/auth/strings';

/**
 * Worker quick profile: name, city, optional skills. Documents, Aadhaar, experience, salary
 * and the rest moved to profile completion (see the S3 report's requests for S4 / Wave 2).
 */
export const WorkerSignup: React.FC = () => {
  const { s, lang } = useAuthStrings();
  const signup = useSignup('worker');

  if (signup.redirect) return <Navigate to={signup.redirect} replace />;

  return (
    <QuickProfileForm
      title={s.workerTitle}
      subtitle={s.workerSubtitle}
      phone={signup.onboarding.phone ?? ''}
      next={signup.onboarding.next}
      name={{ label: s.nameLabel, placeholder: s.namePlaceholder, requiredError: s.nameRequired, autoComplete: 'name' }}
      cityLabel={s.cityLabel}
      chips={{
        legend: s.skillsLegend,
        options: JOB_CATEGORIES.map((c) => ({ value: c.value, label: lang === 'hi' ? c.labelHi : c.label })),
        max: WORKER_SKILLS_MAX,
      }}
      submit={{ label: s.workerSubmit, icon: <Search className="h-5 w-5" aria-hidden="true" /> }}
      switchRole={{
        label: s.switchToEmployer,
        icon: <Users className="h-4 w-4" aria-hidden="true" />,
        onClick: () => signup.switchTo('employer'),
      }}
      submitting={signup.submitting}
      error={signup.error}
      onSubmit={({ name, city, picks }) =>
        void signup.submit((firebaseToken) =>
          registerWorker({
            firebaseToken,
            full_name: name,
            city,
            skills: picks,
            preferred_locations: [city],
            ...signup.consent,
          })
        )
      }
    />
  );
};
