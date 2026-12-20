import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { Button } from '../shared/ui';
import { useAuthStore } from '../store/authStore';
import { track } from '../features/auth/analytics';
import { AuthLayout } from '../features/auth/components/AuthLayout';
import { NotYouBar } from '../features/auth/components/NotYouBar';
import { phonePath, postAuthPath, signupPathFor, type Intent } from '../features/auth/redirect';
import { readOnboarding, updateOnboarding } from '../features/auth/session';
import { useAuthStrings } from '../features/auth/strings';

/** New user without a known intent picks one; returning users never see this. */
export const RoleSelection: React.FC = () => {
  const navigate = useNavigate();
  const { s } = useAuthStrings();
  const { isAuthenticated, user } = useAuthStore();
  const [onboarding] = useState(readOnboarding);

  if (isAuthenticated && user) return <Navigate to={postAuthPath(user.role, onboarding.next)} replace />;
  if (!onboarding.phone) return <Navigate to={phonePath(onboarding.next)} replace />;

  const choose = (role: Intent) => {
    updateOnboarding({ intent: role });
    track('signup_role_selected', { role, source: 'role_step' });
    navigate(signupPathFor(role));
  };

  const options: { role: Intent; title: string; body: string; icon: React.ReactNode }[] = [
    { role: 'worker', title: s.roleWorkerTitle, body: s.roleWorkerBody, icon: <Search className="h-6 w-6" aria-hidden="true" /> },
    { role: 'employer', title: s.roleEmployerTitle, body: s.roleEmployerBody, icon: <Users className="h-6 w-6" aria-hidden="true" /> },
  ];

  return (
    <AuthLayout>
      <div className="flex flex-1 flex-col pb-8">
        <div className="pt-4 lg:pt-0">
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-gray-900 sm:text-3xl">{s.roleTitle}</h1>
          <p className="mt-2 text-base text-gray-600">{s.roleSubtitle}</p>
          <NotYouBar phone={onboarding.phone} next={onboarding.next} />
        </div>

        <div className="mt-6 space-y-3">
          {options.map((opt) => (
            <Button
              key={opt.role}
              type="button"
              variant="outline"
              fullWidth
              onClick={() => choose(opt.role)}
              className="!h-auto min-h-[88px] !justify-start gap-4 !rounded-xl !px-5 !py-4 text-left hover:!border-primary-600 hover:!bg-primary-50"
            >
              <span className="flex h-12 w-12 flex-none items-center justify-center rounded-xl bg-primary-50 text-primary-700">
                {opt.icon}
              </span>
              <span className="flex flex-col">
                <span className="text-lg font-semibold text-gray-900">{opt.title}</span>
                <span className="text-base font-normal text-gray-600">{opt.body}</span>
              </span>
            </Button>
          ))}
        </div>
      </div>
    </AuthLayout>
  );
};
