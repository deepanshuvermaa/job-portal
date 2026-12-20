import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Phone } from 'lucide-react';
import { Button } from '../../../shared/ui';
import { signOutFirebase } from '../../../services/firebase-auth';
import { formatMobile } from '../phone';
import { phonePath } from '../redirect';
import { clearOnboarding } from '../session';
import { fillTemplate, useAuthStrings } from '../strings';
import { TEXT_ACTION_CLASS } from './ui';

/**
 * "Signing up with +91 … / Not you? Use another number" (UX rule 9: shared phones).
 * Starting over drops the pending signup and the Firebase session, keeping `next`.
 */
export const NotYouBar: React.FC<{ phone: string; next?: string | null }> = ({ phone, next }) => {
  const { s } = useAuthStrings();
  const navigate = useNavigate();

  const startOver = () => {
    clearOnboarding();
    void signOutFirebase();
    navigate(phonePath(next), { replace: true });
  };

  return (
    <div className="mt-2 text-base text-gray-600">
      <p>
        {fillTemplate(s.signingUpAs, {
          phone: <span className="whitespace-nowrap font-semibold tabular-nums text-gray-900">+91 {formatMobile(phone)}</span>,
        })}
      </p>
      <Button type="button" variant="ghost" onClick={startOver} className={`-ml-2 ${TEXT_ACTION_CLASS}`}>
        <Phone className="h-4 w-4" aria-hidden="true" />
        {s.notYou}
      </Button>
    </div>
  );
};
