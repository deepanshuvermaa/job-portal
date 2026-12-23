import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LandingPage } from './pages/LandingPage';
import { BottomNav } from './components/BottomNav';
import { AdminNav } from './components/AdminNav';
import { ReconsentPrompt } from './features/account/components/ReconsentPrompt';
import { AccountSuspended } from './features/account/components/AccountSuspended';
import { UpdatePrompt } from './components/UpdatePrompt';
import PWAInstallPrompt from './components/shared/PWAInstallPrompt';
import { PageSkeleton } from './shared/ui';
import { useSessionValidation } from './app/useSessionValidation';
import { useLanguageSync } from './app/useLanguageSync';
import { useAuthStore } from './store/authStore';

/** Route components load on demand; only the landing page ships in the entry chunk. */
function page<K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) {
  return lazy(() => load().then((module) => ({ default: module[name] })));
}

const PhoneAuth = page(() => import('./pages/PhoneAuth'), 'PhoneAuth');
const RoleSelection = page(() => import('./pages/RoleSelection'), 'RoleSelection');
const EmployerSignup = page(() => import('./pages/EmployerSignup'), 'EmployerSignup');
const WorkerSignup = page(() => import('./pages/WorkerSignup'), 'WorkerSignup');
const VerificationPending = page(() => import('./pages/VerificationPending'), 'VerificationPending');
const AdminLogin = page(() => import('./pages/AdminLogin'), 'AdminLogin');
const PublicJobsPage = page(() => import('./pages/PublicJobsPage'), 'PublicJobsPage');
const EmployerDashboard = page(() => import('./pages/EmployerDashboard'), 'EmployerDashboard');
const EmployerProfile = page(() => import('./pages/EmployerProfile'), 'EmployerProfile');
const EmployerProfileEdit = page(() => import('./pages/EmployerProfileEdit'), 'EmployerProfileEdit');
const EmployerJobs = page(() => import('./pages/EmployerJobs'), 'EmployerJobs');
const EmployerJobApplications = page(() => import('./pages/EmployerJobApplications'), 'EmployerJobApplications');
const JobAnalytics = page(() => import('./pages/JobAnalytics'), 'JobAnalytics');
const PostJob = page(() => import('./pages/PostJob'), 'PostJob');
const BrowseWorkers = page(() => import('./pages/BrowseWorkers'), 'BrowseWorkers');
const JobTemplates = page(() => import('./pages/JobTemplates'), 'JobTemplates');
const PublicWorkerProfile = page(() => import('./pages/PublicWorkerProfile'), 'PublicWorkerProfile');
const EmployerPricingPage = page(() => import('./pages/EmployerPricingPage'), 'EmployerPricingPage');
const EmployerInterviewsPage = page(() => import('./pages/EmployerInterviewsPage'), 'EmployerInterviewsPage');
const WorkerDashboard = page(() => import('./pages/WorkerDashboard'), 'WorkerDashboard');
const WorkerProfileEdit = page(() => import('./pages/WorkerProfileEdit'), 'WorkerProfileEdit');
const JobFeed = page(() => import('./pages/JobFeed'), 'JobFeed');
const JobDetails = page(() => import('./pages/JobDetails'), 'JobDetails');
const WorkerApplications = page(() => import('./pages/WorkerApplications'), 'WorkerApplications');
const SavedJobs = page(() => import('./pages/SavedJobs'), 'SavedJobs');
const JobAlerts = page(() => import('./pages/JobAlerts'), 'JobAlerts');
const PublicEmployerPage = page(() => import('./pages/PublicEmployerPage'), 'PublicEmployerPage');
const AdminDashboard = page(() => import('./pages/AdminDashboard'), 'AdminDashboard');
const AdminReports = page(() => import('./pages/AdminReports'), 'AdminReports');
const AdminAllJobs = page(() => import('./pages/AdminAllJobs'), 'AdminAllJobs');
const AdminJob360Page = page(() => import('./features/admin/pages/AdminJob360Page'), 'AdminJob360Page');
const AdminQueuesPage = page(() => import('./features/admin/pages/AdminQueuesPage'), 'AdminQueuesPage');
const AdminUsersPage = page(() => import('./features/admin/pages/AdminUsersPage'), 'AdminUsersPage');
const AdminUser360Page = page(() => import('./features/admin/pages/AdminUser360Page'), 'AdminUser360Page');
const AdminAuditPage = page(() => import('./features/admin/pages/AdminAuditPage'), 'AdminAuditPage');
const AdminBillingPage = page(() => import('./features/admin/pages/AdminBillingPage'), 'AdminBillingPage');
const AdminReviewsPage = page(() => import('./features/admin/pages/AdminReviewsPage'), 'AdminReviewsPage');
const AdminRoleGate = page(() => import('./features/admin/components/AdminRoleGate'), 'AdminRoleGate');
const AdminPostJobPage = page(() => import('./features/admin/pages/AdminPostJobPage'), 'AdminPostJobPage');
const AdminTeamPage = page(() => import('./features/admin/pages/AdminTeamPage'), 'AdminTeamPage');
const AdminTestimonialsPage = page(() => import('./features/admin/pages/AdminTestimonialsPage'), 'AdminTestimonialsPage');
const PasswordPage = page(() => import('./features/account/pages/PasswordPage'), 'PasswordPage');
const Notifications = page(() => import('./pages/Notifications'), 'Notifications');
const NotificationSettings = page(() => import('./features/notifications/pages/NotificationSettings'), 'NotificationSettings');
const PushPrompt = lazy(() => import('./features/notifications/components/PushPrompt'));
const MyReports = page(() => import('./pages/MyReports'), 'MyReports');
const ReportJob = page(() => import('./pages/ReportJob'), 'ReportJob');
const ReportUser = page(() => import('./pages/ReportUser'), 'ReportUser');
const TermsPage = page(() => import('./features/legal/pages/LegalPage'), 'TermsPage');
const RefundPage = page(() => import('./features/legal/pages/LegalPage'), 'RefundPage');
const GrievancePage = page(() => import('./features/legal/pages/LegalPage'), 'GrievancePage');
const ContactPage = page(() => import('./features/legal/pages/LegalPage'), 'ContactPage');
const PublicPricingPage = page(() => import('./features/payments/pages/PublicPricingPage'), 'PublicPricingPage');
const AccountPage = page(() => import('./features/account/pages/AccountPage'), 'AccountPage');
const PrivacyPage = page(() => import('./features/legal/pages/LegalPage'), 'PrivacyPage');
const NotFound = page(() => import('./pages/NotFound'), 'NotFound');
const SeoPageRoute = page(() => import('./features/seo/pages/SeoPageRoute'), 'SeoPageRoute');
const EmployerApplicantsPage = page(() => import('./pages/EmployerApplicantsPage'), 'EmployerApplicantsPage');

/** Old login entry points all lead to the one phone login, keeping ?next= and friends. */
const ToPhoneLogin: React.FC = () => {
  const { search } = useLocation();
  return <Navigate to={`/auth/phone${search}`} replace />;
};

const App: React.FC = () => {
  useSessionValidation();
  useLanguageSync();
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const suspended = useAuthStore((s) => s.suspended);

  if (suspended) {
    return (
      <Suspense fallback={null}>
        <AccountSuspended />
      </Suspense>
    );
  }

  return (
    <>
      <Toaster
        position="bottom-center"
        containerStyle={{ bottom: 88 }}
        toastOptions={{
          duration: 4000,
          className: '!bg-gray-900 !text-white !text-base !rounded-xl !px-4 !py-3 !max-w-md',
          success: { duration: 3000 },
          error: { duration: 5000 },
        }}
      />
      {/* These read the dictionary; waiting for it must never hold back the page itself (landing included). */}
      <Suspense fallback={null}>
        <PWAInstallPrompt />
        <UpdatePrompt />
        <AdminNav />
        <ReconsentPrompt />
      </Suspense>
      {signedIn && (
        <Suspense fallback={null}>
          <PushPrompt />
        </Suspense>
      )}
      <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/language" element={<ToPhoneLogin />} />
          <Route path="/auth/login" element={<ToPhoneLogin />} />
          <Route path="/auth/forgot-password" element={<ToPhoneLogin />} />
          <Route path="/auth/phone" element={<PhoneAuth />} />
          <Route path="/auth/role-select" element={<RoleSelection />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/refund-policy" element={<RefundPage />} />
          <Route path="/grievance" element={<GrievancePage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/pricing" element={<PublicPricingPage />} />
          <Route path="/jobs" element={<PublicJobsPage />} />

          <Route path="/employer/signup" element={<EmployerSignup />} />
          <Route path="/employer/verification-pending" element={<VerificationPending />} />
          <Route element={<ProtectedRoute role="employer" />}>
            <Route path="/employer/dashboard" element={<EmployerDashboard />} />
            <Route path="/employer/profile" element={<EmployerProfile />} />
            <Route path="/employer/profile/edit" element={<EmployerProfileEdit />} />
            <Route path="/employer/jobs" element={<EmployerJobs />} />
            <Route path="/employer/applicants" element={<EmployerApplicantsPage />} />
            <Route path="/employer/jobs/:jobId/applications" element={<EmployerJobApplications />} />
            <Route path="/employer/jobs/:jobId/analytics" element={<JobAnalytics />} />
            <Route path="/employer/post-job" element={<PostJob />} />
            <Route path="/employer/jobs/:jobId/edit" element={<PostJob />} />
            <Route path="/employer/browse-workers" element={<BrowseWorkers />} />
            <Route path="/employer/templates" element={<JobTemplates />} />
            <Route path="/employer/workers/:workerId" element={<PublicWorkerProfile />} />
            <Route path="/employer/pricing" element={<EmployerPricingPage />} />
            <Route path="/employer/interviews" element={<EmployerInterviewsPage />} />
          </Route>

          <Route path="/worker/signup" element={<WorkerSignup />} />
          <Route element={<ProtectedRoute role="worker" />}>
            <Route path="/worker/dashboard" element={<WorkerDashboard />} />
            <Route path="/worker/profile/edit" element={<WorkerProfileEdit />} />
            <Route path="/worker/jobs" element={<JobFeed />} />
            <Route path="/worker/jobs/:jobId" element={<JobDetails />} />
            <Route path="/worker/applications" element={<WorkerApplications />} />
            <Route path="/worker/saved-jobs" element={<SavedJobs />} />
            <Route path="/worker/job-alerts" element={<JobAlerts />} />
            <Route path="/worker/employers/:employerId" element={<PublicEmployerPage />} />
          </Route>

          <Route path="/admin/login" element={<AdminLogin />} />
          <Route element={<ProtectedRoute role="admin" />}>
            <Route element={<AdminRoleGate />}>
              <Route path="/admin/dashboard" element={<AdminDashboard />} />
              <Route path="/admin/reports" element={<AdminReports />} />
              <Route path="/admin/jobs" element={<AdminAllJobs />} />
              <Route path="/admin/jobs/new" element={<AdminPostJobPage />} />
              <Route path="/admin/jobs/:jobId" element={<AdminJob360Page />} />
              <Route path="/admin/queues" element={<AdminQueuesPage />} />
              <Route path="/admin/users" element={<AdminUsersPage />} />
              <Route path="/admin/users/:userId" element={<AdminUser360Page />} />
              <Route path="/admin/reviews" element={<AdminReviewsPage />} />
              <Route path="/admin/audit" element={<AdminAuditPage />} />
              <Route path="/admin/billing" element={<AdminBillingPage />} />
              <Route path="/admin/team" element={<AdminTeamPage />} />
              <Route path="/admin/testimonials" element={<AdminTestimonialsPage />} />
            </Route>
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route path="/account" element={<AccountPage />} />
            <Route path="/account/password" element={<PasswordPage />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/notifications/settings" element={<NotificationSettings />} />
            <Route path="/reports" element={<MyReports />} />
            <Route path="/report/job/:jobId" element={<ReportJob />} />
            <Route path="/report/user/:userId" element={<ReportUser />} />
          </Route>

          {/* Crawlable city, work and job pages (and their /hi versions); static routes above always win. */}
          <Route path="/job/:slug" element={<SeoPageRoute />} />
          <Route path="/hi/job/:slug" element={<SeoPageRoute />} />
          <Route path="/hi/:slug" element={<SeoPageRoute />} />
          <Route path="/:slug" element={<SeoPageRoute />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      <Suspense fallback={null}>
        <BottomNav />
      </Suspense>
    </>
  );
};

export default App;
