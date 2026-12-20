import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuthStore } from '../store/authStore';
import { preloadFirebaseAuth, signOutFirebase } from '../services/firebase-auth';
import { verifyFirebaseLogin } from '../features/auth/api';
import { track } from '../features/auth/analytics';
import { AuthLayout } from '../features/auth/components/AuthLayout';
import { OtpStep } from '../features/auth/components/OtpStep';
import { PhoneStep } from '../features/auth/components/PhoneStep';
import { useOtpBackStep } from '../features/auth/hooks/useOtpBackStep';
import { RECAPTCHA_HOST_ID, useOtpFlow } from '../features/auth/hooks/useOtpFlow';
import { intentFromNext, nextFromSearch, parseIntent, postAuthPath, signupPathFor, type Intent } from '../features/auth/redirect';
import { announceRestoredAccount } from '../features/auth/restored';
import { clearOnboarding, readOnboarding, updateOnboarding } from '../features/auth/session';
import { useAuthStrings } from '../features/auth/strings';

/**
 * The one door: phone → OTP for both login and signup (plan §4).
 * Query: `next` (or legacy `redirect`), `intent=worker|employer`, `reason=suspended`.
 */
export const PhoneAuth: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { s, lang } = useAuthStrings();
  const { isAuthenticated, user, login } = useAuthStore();

  // Read once: the URL decides `next`; intent comes from the URL, an earlier chip choice, or the side `next` is on
  // (the chip then shows pre-selected, so it can still be changed).
  const [initial] = useState(() => {
    const urlIntent = parseIntent(params.get('intent'));
    const saved = readOnboarding();
    const next = nextFromSearch(params);
    return {
      next,
      intent: urlIntent ?? saved.intent ?? intentFromNext(next),
      intentFromUrl: urlIntent !== null,
      whatsappOptIn: saved.whatsappOptIn ?? false,
      suspended: params.get('reason') === 'suspended',
    };
  });
  const [intent, setIntent] = useState<Intent | null>(initial.intent);
  const [whatsappOptIn, setWhatsappOptIn] = useState(initial.whatsappOptIn);

  useEffect(() => {
    track('auth_viewed', { intent: initial.intent ?? 'unknown', has_next: !!initial.next, reason: initial.suspended ? 'suspended' : undefined });
  }, [initial]);

  const backStep = useOtpBackStep();
  const flow = useOtpFlow({
    languageCode: lang,
    onCodeSent: backStep.push,
    source: 'user',
    onVerified: async (idToken, phone) => {
      const result = await verifyFirebaseLogin(idToken);
      if (result.user && result.tokens && !result.isNewUser) {
        clearOnboarding();
        void signOutFirebase();
        login(result.user, result.tokens.accessToken, result.tokens.refreshToken);
        announceRestoredAccount(result);
        const { role } = result.user;
        if (intent && role !== intent && (role === 'worker' || role === 'employer')) {
          toast.success(role === 'worker' ? s.signedInAsWorker : s.signedInAsEmployer, { duration: 8000 });
        }
        navigate(postAuthPath(role, initial.next), { replace: true });
        return;
      }
      updateOnboarding({ phone, intent: intent ?? undefined, next: initial.next ?? undefined, whatsappOptIn });
      if (intent) {
        track('signup_role_selected', { role: intent, source: initial.intentFromUrl ? 'url' : 'chip' });
        navigate(signupPathFor(intent), { replace: true });
      } else {
        navigate('/auth/role-select', { replace: true });
      }
    },
  });

  if (isAuthenticated && user) {
    return <Navigate to={postAuthPath(user.role, initial.next)} replace />;
  }

  return (
    <AuthLayout>
      <div id={RECAPTCHA_HOST_ID} />
      {!(flow.step === 'otp' && backStep.inHistory) ? (
        <PhoneStep
          flow={flow}
          title={s.phoneTitle}
          subtitle={s.phoneSubtitle}
          notice={initial.suspended && !flow.error ? s.errors.suspended : null}
          onEngage={preloadFirebaseAuth}
          intent={
            initial.intentFromUrl
              ? undefined
              : {
                  value: intent,
                  onChange: (next) => {
                    setIntent(next);
                    updateOnboarding({ intent: next ?? undefined });
                  },
                }
          }
          consent={{
            whatsappOptIn,
            onWhatsappChange: (checked) => {
              setWhatsappOptIn(checked);
              updateOnboarding({ whatsappOptIn: checked });
            },
          }}
        />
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
