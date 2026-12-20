import React, { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { preloadFirebaseAuth, signOutFirebase } from '../services/firebase-auth';
import { verifyFirebaseLogin } from '../features/auth/api';
import { AuthLayout } from '../features/auth/components/AuthLayout';
import { OtpStep } from '../features/auth/components/OtpStep';
import { PhoneStep } from '../features/auth/components/PhoneStep';
import { AuthFlowError } from '../features/auth/errors';
import { useOtpBackStep } from '../features/auth/hooks/useOtpBackStep';
import { RECAPTCHA_HOST_ID, useOtpFlow } from '../features/auth/hooks/useOtpFlow';
import { dashboardFor, nextFromSearch, postAuthPath } from '../features/auth/redirect';
import { useAuthStrings } from '../features/auth/strings';

/**
 * Admin login uses the same phone OTP as everyone else. Admin rights come only from the
 * database role; any other account (or a number with no account) is refused here and its
 * tokens are discarded.
 */
export const AdminLogin: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { s, lang } = useAuthStrings();
  const { isAuthenticated, user, login } = useAuthStore();
  const [next] = useState(() => nextFromSearch(params));

  const backStep = useOtpBackStep();
  const flow = useOtpFlow({
    languageCode: lang,
    onCodeSent: backStep.push,
    source: 'admin',
    onVerified: async (idToken) => {
      const result = await verifyFirebaseLogin(idToken);
      void signOutFirebase();
      if (result.isNewUser || !result.tokens || result.user?.role !== 'admin') {
        throw new AuthFlowError('notAdmin');
      }
      login(result.user, result.tokens.accessToken, result.tokens.refreshToken);
      navigate(postAuthPath('admin', next), { replace: true });
    },
  });

  if (isAuthenticated && user) {
    return <Navigate to={user.role === 'admin' ? postAuthPath('admin', next) : dashboardFor(user.role)} replace />;
  }

  return (
    <AuthLayout brand={false}>
      <div id={RECAPTCHA_HOST_ID} />
      {!(flow.step === 'otp' && backStep.inHistory) ? (
        <PhoneStep flow={flow} title={s.adminTitle} subtitle={s.adminSubtitle} onEngage={preloadFirebaseAuth} />
      ) : (
        <OtpStep
          flow={flow}
          onEdit={() => {
            flow.editNumber();
            backStep.pop();
          }}
        />
      )}
    </AuthLayout>
  );
};
