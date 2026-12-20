import { useLocation, useNavigate } from 'react-router-dom';

/**
 * Gives the OTP step its own history entry (same URL, `state.otpStep`), so the phone's
 * Back button returns to the number instead of leaving the login page (UX rule 9).
 */
export function useOtpBackStep() {
  const navigate = useNavigate();
  const location = useLocation();
  const inHistory = (location.state as { otpStep?: boolean } | null)?.otpStep === true;

  return {
    inHistory,
    push: () => {
      if (!inHistory) navigate(`${location.pathname}${location.search}`, { state: { otpStep: true } });
    },
    pop: () => {
      if (inHistory) navigate(-1);
    },
  };
}
