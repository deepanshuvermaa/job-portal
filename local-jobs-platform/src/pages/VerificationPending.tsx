import React from 'react';
import { Navigate } from 'react-router-dom';
import { BadgeCheck, Clock, LayoutDashboard, Pencil, XCircle } from 'lucide-react';
import { ButtonLink, Card } from '../shared/ui';
import { useAuthStore } from '../store/authStore';
import { useVerificationStatus, type VerificationStatus } from '../features/auth/api';
import { AuthLayout } from '../features/auth/components/AuthLayout';
import { RouteSkeleton } from '../features/auth/components/RouteSkeleton';
import { dashboardFor, phonePath } from '../features/auth/redirect';
import { useAuthStrings } from '../features/auth/strings';
import { cn } from '../shared/lib/cn';

const STATUS_STYLE: Record<VerificationStatus, { icon: React.ReactNode; tone: string }> = {
  pending: { icon: <Clock className="h-6 w-6" aria-hidden="true" />, tone: 'bg-amber-50 text-amber-800' },
  approved: { icon: <BadgeCheck className="h-6 w-6" aria-hidden="true" />, tone: 'bg-green-50 text-green-800' },
  rejected: { icon: <XCircle className="h-6 w-6" aria-hidden="true" />, tone: 'bg-red-50 text-red-800' },
};

/**
 * Informational, never a wall (plan §4): the account works while the ID check runs.
 * Kept as a page rather than a redirect because it is the only place a rejection reason
 * is shown today, and existing links/bookmarks point here.
 */
export const VerificationPending: React.FC = () => {
  const { s } = useAuthStrings();
  const { isAuthenticated, user } = useAuthStore();
  const role = user?.role === 'worker' || user?.role === 'employer' ? user.role : null;
  const { data, isLoading } = useVerificationStatus(role);

  if (!isAuthenticated || !user) return <Navigate to={phonePath('/employer/verification-pending')} replace />;
  if (!role) return <Navigate to={dashboardFor(user.role)} replace />;
  if (isLoading) return <RouteSkeleton />;

  const status: VerificationStatus = data?.status ?? 'pending';
  const copy = {
    pending: { title: s.verifyPendingTitle, body: s.verifyPendingBody },
    approved: { title: s.verifyApprovedTitle, body: s.verifyApprovedBody },
    rejected: { title: s.verifyRejectedTitle, body: s.verifyRejectedBody },
  }[status];

  return (
    <AuthLayout brand={false}>
      <div className="flex flex-1 flex-col pb-8 pt-4 lg:pt-0">
        <Card className="rounded-xl p-5 shadow-none">
          <div className={cn('inline-flex h-12 w-12 items-center justify-center rounded-xl', STATUS_STYLE[status].tone)}>
            {STATUS_STYLE[status].icon}
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-gray-900">{copy.title}</h1>
          <p className="mt-2 text-base text-gray-700">{copy.body}</p>
          {status === 'rejected' && data?.rejectionReason && (
            <p className="mt-4 rounded-xl bg-red-50 p-4 text-base text-red-800">
              <span className="font-semibold">{s.verifyReasonLabel}: </span>
              {data.rejectionReason}
            </p>
          )}
        </Card>

        <div className="mt-6 space-y-3">
          <ButtonLink to={dashboardFor(role)} size="xl" fullWidth icon={<LayoutDashboard className="h-5 w-5" aria-hidden="true" />}>
            {s.goToDashboard}
          </ButtonLink>
          {status === 'rejected' && (
            <ButtonLink
              to={role === 'worker' ? '/worker/profile/edit' : '/employer/profile/edit'}
              variant="outline"
              size="xl"
              fullWidth
              icon={<Pencil className="h-5 w-5" aria-hidden="true" />}
            >
              {s.updateProfile}
            </ButtonLink>
          )}
        </div>
      </div>
    </AuthLayout>
  );
};
