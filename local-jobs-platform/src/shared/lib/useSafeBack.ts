import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { roleHome } from './routes';

/** React Router stores the in-app history position as `idx`; 0 means this page was the entry point. */
const hasInAppHistory = () => {
  const state = window.history.state as { idx?: number } | null;
  return typeof state?.idx === 'number' && state.idx > 0;
};

/** Back that always works (UX_PRINCIPLES rule 9): previous page, else `fallback`, else the role home. */
export function useSafeBack(fallback?: string) {
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.user?.role);
  return useCallback(() => {
    if (hasInAppHistory()) navigate(-1);
    else navigate(fallback ?? roleHome(role), { replace: true });
  }, [navigate, fallback, role]);
}
