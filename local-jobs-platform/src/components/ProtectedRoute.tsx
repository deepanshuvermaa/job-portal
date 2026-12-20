import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { RouteSkeleton } from '../features/auth/components/RouteSkeleton';
import { dashboardFor } from '../features/auth/redirect';

interface ProtectedRouteProps {
  role?: 'worker' | 'employer' | 'admin';
}

/**
 * Signed-out visitors go to the one login door with `next` set to where they were going
 * (CONTRACTS §5). A user with the wrong role goes to their own dashboard.
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ role }) => {
  const { isAuthenticated, user, loading, token } = useAuthStore();
  const location = useLocation();

  if (loading || (token && !user)) return <RouteSkeleton />;

  if (!isAuthenticated || !user) {
    const next = encodeURIComponent(location.pathname + location.search);
    // Admins have their own door; the shared one asks "I want a job / I want to hire" (A-17).
    return <Navigate to={`${role === 'admin' ? '/admin/login' : '/auth/phone'}?next=${next}`} replace />;
  }

  if (role && user.role !== role) return <Navigate to={dashboardFor(user.role)} replace />;

  return <Outlet />;
};
