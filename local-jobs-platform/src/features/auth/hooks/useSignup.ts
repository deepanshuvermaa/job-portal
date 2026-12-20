import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../../store/authStore';
import { getFreshIdToken, signOutFirebase } from '../../../services/firebase-auth';
import { TERMS_VERSION, type ConsentFields, type SessionResult } from '../api';
import { track } from '../analytics';
import { AuthFlowError, mapAuthError } from '../errors';
import { announceRestoredAccount } from '../restored';
import { phonePath, postAuthPath, signupPathFor, type Intent } from '../redirect';
import { clearOnboarding, readOnboarding, updateOnboarding } from '../session';
import type { AuthErrorKey } from '../strings';

/**
 * Quick-profile submit for a new account. The Firebase ID token is minted fresh at submit
 * time (`getIdToken(true)`), never stored; after `register/*` the user goes straight to
 * `next` or their dashboard. There is no verification wall.
 */
export function useSignup(role: Intent) {
  const navigate = useNavigate();
  const { isAuthenticated, user, login } = useAuthStore();
  const [onboarding] = useState(readOnboarding);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<AuthErrorKey | null>(null);

  const redirect =
    isAuthenticated && user
      ? postAuthPath(user.role, onboarding.next)
      : onboarding.phone
        ? null
        : phonePath(onboarding.next);

  const consent: ConsentFields = {
    terms_accepted: true,
    terms_version: TERMS_VERSION,
    whatsapp_opt_in: onboarding.whatsappOptIn ?? false,
  };

  const submit = async (register: (firebaseToken: string) => Promise<SessionResult>) => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const firebaseToken = await getFreshIdToken();
      if (!firebaseToken) throw new AuthFlowError('sessionLost');
      const session = await register(firebaseToken);
      clearOnboarding();
      void signOutFirebase();
      login(session.user, session.tokens.accessToken, session.tokens.refreshToken);
      announceRestoredAccount(session);
      track('signup_completed', { role });
      navigate(postAuthPath(session.user?.role ?? role, onboarding.next), { replace: true });
    } catch (err) {
      setError(mapAuthError(err));
      setSubmitting(false);
    }
  };

  const switchTo = (other: Intent) => {
    updateOnboarding({ intent: other });
    track('signup_role_selected', { role: other, source: 'switch' });
    navigate(signupPathFor(other), { replace: true });
  };

  return { onboarding, redirect, consent, submit, submitting, error, switchTo };
}
