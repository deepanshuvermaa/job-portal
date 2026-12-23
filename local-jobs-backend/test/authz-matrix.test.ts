/**
 * Authorization matrix for the Wave 1 API surface. Expectations encode CONTRACTS.md §4.
 * The runner and presets are in test/helpers/authz.ts; later areas add their own tables in test/authz/.
 */
import { IDS } from './helpers/fixtures';
import { PNG_1PX } from './helpers/mocks';
import { runAuthzMatrix, type RouteCase, OK, DENY, all, PUBLIC, AUTHED, WORKER_ONLY, WORKER_OWNER, EMPLOYER_ONLY, EMPLOYER_OWNER, ADMIN_ONLY, REMOVED, future } from './helpers/authz';

const NO_TESTIMONIAL = '00000000-0000-4000-8000-000000000000';

const ROUTES: RouteCase[] = [
  // ---- infrastructure ----
  { method: 'get', path: '/health', expect: PUBLIC },
  { method: 'get', path: '/ready', expect: PUBLIC },

  // ---- auth ----
  { method: 'get', path: '/api/auth/me', expect: AUTHED },
  // Open to anyone; its answers are tested in admin/assisted.test.ts. A bad body shows no token gate stands in front.
  { method: 'post', path: '/api/auth/password/login', body: { phone: '123', password: 'x' }, expect: all(400) },
  // Admin accounts sign in with an OTP only, so they cannot set a password.
  { method: 'put', path: '/api/auth/password', body: { new_password: 'first-password' }, expect: { anon: 401, worker: OK, otherWorker: OK, employer: OK, otherEmployer: OK, admin: 403 } },

  // ---- removed endpoints (CONTRACTS §4 "Removed") ----
  { method: 'post', path: '/api/auth/send-otp', body: { phone: '9000000001' }, expect: REMOVED },
  { method: 'post', path: '/api/auth/verify-otp', body: { phone: '9000000001', otp: '123456' }, expect: REMOVED },
  { method: 'post', path: '/api/auth/register/worker', body: { phone: '9000000005' }, expect: REMOVED },
  { method: 'post', path: '/api/auth/register/employer', body: { phone: '9000000006' }, expect: REMOVED },
  { method: 'post', path: '/api/auth/login', body: { phone: '9000000001', password: 'x' }, expect: REMOVED },
  { method: 'post', path: '/api/auth/forgot-password', body: { phone: '9000000001' }, expect: REMOVED },
  { method: 'post', path: '/api/auth/admin/login', body: { password: 'x' }, expect: REMOVED },
  { method: 'get', path: '/api/admin/jobs/debug', expect: REMOVED },
  { method: 'post', path: '/api/referrals/generate-code', expect: REMOVED },
  { method: 'post', path: '/api/referrals/apply', body: { referral_code: 'WOR-1', referred_id: IDS.W2 }, expect: REMOVED },
  { method: 'get', path: '/api/referrals/my', expect: REMOVED },
  { method: 'get', path: '/api/connections/admin', expect: REMOVED },
  { method: 'put', path: `/api/connections/${IDS.C1}/approve`, expect: REMOVED },
  { method: 'put', path: `/api/connections/${IDS.C1}/reject`, expect: REMOVED },

  // ---- workers ----
  { method: 'get', path: '/api/workers/profile', expect: WORKER_ONLY },
  { method: 'put', path: '/api/workers/profile', body: { bio: 'Updated bio' }, expect: WORKER_ONLY },
  { method: 'post', path: '/api/workers/upload-document', upload: { field: 'document', documentType: 'photo' }, expect: WORKER_ONLY },
  { method: 'get', path: '/api/workers/jobs/search', expect: PUBLIC },
  { method: 'post', path: `/api/workers/jobs/${IDS.J5}/apply`, body: { cover_letter: 'Interested' }, expect: WORKER_ONLY },
  { method: 'get', path: '/api/workers/jobs/recommended', expect: WORKER_ONLY },
  { method: 'get', path: '/api/workers/applications', expect: WORKER_ONLY },
  { method: 'delete', path: `/api/workers/applications/${IDS.APP1}`, expect: WORKER_OWNER },
  { method: 'post', path: `/api/workers/jobs/${IDS.J3}/save`, expect: WORKER_ONLY },
  { method: 'delete', path: `/api/workers/jobs/${IDS.J1}/save`, expect: WORKER_ONLY },
  { method: 'get', path: '/api/workers/saved-jobs', expect: WORKER_ONLY },
  { method: 'get', path: `/api/workers/jobs/${IDS.J1}/is-saved`, expect: WORKER_ONLY },
  { method: 'get', path: `/api/workers/jobs/${IDS.J1}/is-applied`, expect: WORKER_ONLY },
  // Signed-in readers only since wave 4 (#11, CONTRACTS A38).
  { method: 'get', path: `/api/workers/${IDS.W1}/reviews`, expect: AUTHED },

  // ---- employers ----
  { method: 'get', path: '/api/employers/profile', expect: EMPLOYER_ONLY },
  { method: 'put', path: '/api/employers/profile', body: { description: 'We hire drivers' }, expect: EMPLOYER_ONLY },
  { method: 'post', path: '/api/employers/upload-document', upload: { field: 'document', documentType: 'business_logo' }, expect: EMPLOYER_ONLY },
  {
    method: 'post',
    path: '/api/employers/jobs',
    body: { title: 'Driver', description: 'Drive a van', job_type: 'driver', employment_type: 'full-time', city: 'Pune' },
    expect: EMPLOYER_ONLY,
  },
  { method: 'get', path: '/api/employers/workers/browse', expect: EMPLOYER_ONLY },
  { method: 'get', path: '/api/employers/jobs', expect: EMPLOYER_ONLY },
  { method: 'get', path: `/api/employers/jobs/${IDS.J1}/applications`, expect: EMPLOYER_OWNER },
  { method: 'put', path: '/api/employers/applications/bulk', body: { applicationIds: [IDS.APP1], status: 'shortlisted' }, expect: EMPLOYER_OWNER },
  { method: 'put', path: `/api/employers/applications/${IDS.APP1}`, body: { status: 'shortlisted' }, expect: { ...EMPLOYER_OWNER, admin: OK } },
  { method: 'put', path: `/api/employers/jobs/${IDS.J1}`, body: { title: 'Senior Delivery Driver' }, expect: EMPLOYER_OWNER },
  { method: 'put', path: `/api/employers/jobs/${IDS.J1}/close`, expect: EMPLOYER_OWNER },
  { method: 'put', path: `/api/employers/jobs/${IDS.J4}/reopen`, expect: EMPLOYER_OWNER },
  { method: 'put', path: `/api/employers/jobs/${IDS.J1}/extend`, body: { days: 15 }, expect: EMPLOYER_OWNER },
  // The edit form's single job (wave 4, CONTRACTS A38).
  { method: 'get', path: `/api/employers/jobs/${IDS.J1}`, expect: EMPLOYER_OWNER },
  { method: 'get', path: `/api/employers/jobs/${IDS.J1}/analytics`, expect: EMPLOYER_OWNER },
  {
    method: 'post',
    path: '/api/employers/templates',
    body: { template_name: 'Cook tpl', title: 'Cook', description: 'Cook food', job_type: 'cook', employment_type: 'full-time', city: 'Pune' },
    expect: EMPLOYER_ONLY,
  },
  { method: 'get', path: '/api/employers/templates', expect: EMPLOYER_ONLY },
  { method: 'delete', path: `/api/employers/templates/${IDS.T1}`, expect: EMPLOYER_OWNER },
  { method: 'post', path: `/api/employers/templates/${IDS.T1}/create-job`, expect: EMPLOYER_OWNER },
  // Signed-in readers only since wave 4 (#11, CONTRACTS A38).
  { method: 'get', path: `/api/employers/${IDS.E1}/reviews`, expect: AUTHED },

  // ---- admin ----
  { method: 'get', path: '/api/admin/pending-verifications', expect: REMOVED },
  { method: 'put', path: `/api/admin/workers/${IDS.W2}/verify`, body: { status: 'approved' }, expect: ADMIN_ONLY },
  { method: 'put', path: `/api/admin/employers/${IDS.E2}/verify`, body: { status: 'approved' }, expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/dashboard', expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/jobs/pending', expect: REMOVED },
  { method: 'put', path: `/api/admin/jobs/${IDS.J2}/approve`, expect: ADMIN_ONLY },
  { method: 'put', path: `/api/admin/jobs/${IDS.J2}/reject`, body: { reason_code: 'looks_like_scam' }, expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/connections', expect: REMOVED },
  { method: 'put', path: `/api/admin/connections/${IDS.C1}/approve`, expect: REMOVED },
  { method: 'put', path: `/api/admin/connections/${IDS.C1}/reject`, body: { admin_notes: 'No' }, expect: REMOVED },
  { method: 'get', path: '/api/admin/jobs/all', expect: ADMIN_ONLY },
  {
    method: 'post',
    path: '/api/admin/jobs',
    body: {
      employer: { phone: '9000000202', contact_person: 'Ramesh Patil', business_name: 'Patil Tea Stall', city: 'Pune' },
      job: { title: 'Tea stall helper', description: 'Serve tea', job_type: 'helper', employment_type: 'full-time', city: 'Pune' },
      consent: true,
    },
    expect: ADMIN_ONLY,
  },
  { method: 'put', path: `/api/admin/users/${IDS.W2}/password`, body: { password: 'temporary-pass' }, expect: ADMIN_ONLY },
  { method: 'post', path: `/api/admin/users/${IDS.W2}/sessions/revoke`, expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/applications', expect: REMOVED },
  { method: 'put', path: `/api/admin/applications/${IDS.APP2}`, body: { action: 'approve' }, expect: REMOVED },
  { method: 'get', path: '/api/admin/reports', expect: ADMIN_ONLY },
  { method: 'put', path: `/api/admin/reports/${IDS.R1}`, body: { status: 'resolved', admin_notes: 'Handled' }, expect: ADMIN_ONLY },
  { method: 'put', path: `/api/admin/users/${IDS.W2}/ban`, expect: ADMIN_ONLY },
  { method: 'put', path: `/api/admin/users/${IDS.W2}/unban`, expect: ADMIN_ONLY },
  { method: 'delete', path: `/api/admin/users/${IDS.W2}`, body: { confirm: IDS.W2 }, expect: ADMIN_ONLY },
  { method: 'get', path: '/api/admin/team', expect: ADMIN_ONLY },
  { method: 'post', path: '/api/admin/team', body: { phone: '9000000302', role: 'support' }, expect: ADMIN_ONLY },
  { method: 'put', path: '/api/admin/team/user-admin-support', body: { role: 'support' }, expect: { ...ADMIN_ONLY, admin: 404 } },
  { method: 'delete', path: '/api/admin/team/user-admin-support', expect: { ...ADMIN_ONLY, admin: 404 } },
  { method: 'get', path: '/api/admin/testimonials', expect: ADMIN_ONLY },
  { method: 'post', path: '/api/admin/testimonials', body: { author_name: 'Test Person', quote: 'A quote long enough to pass.', consent: true }, expect: ADMIN_ONLY },
  // No testimonial has this id, so the owner gets 404; nobody else gets past the permission check.
  { method: 'put', path: `/api/admin/testimonials/${NO_TESTIMONIAL}`, body: { is_active: false }, expect: { ...ADMIN_ONLY, admin: 404 } },
  { method: 'delete', path: `/api/admin/testimonials/${NO_TESTIMONIAL}`, expect: { ...ADMIN_ONLY, admin: 404 } },
  { method: 'post', path: `/api/admin/testimonials/${NO_TESTIMONIAL}/photo`, upload: { field: 'photo', documentType: 'photo' }, expect: { ...ADMIN_ONLY, admin: 404 } },
  { method: 'get', path: '/api/admin/reviews', expect: ADMIN_ONLY },
  { method: 'put', path: `/api/admin/reviews/${IDS.RV1}/hide`, expect: ADMIN_ONLY },
  { method: 'put', path: `/api/admin/reviews/${IDS.RV1}/show`, expect: ADMIN_ONLY },

  // ---- jobs (public detail) ----
  { method: 'get', path: `/api/jobs/${IDS.J1}`, expect: PUBLIC },
  {
    method: 'get',
    path: `/api/jobs/${IDS.J2}`,
    expect: { anon: 404, worker: 404, otherWorker: 404, employer: OK, otherEmployer: 404, admin: OK },
  },

  // ---- reviews & reports ----
  {
    method: 'post',
    path: '/api/reviews',
    body: { reviewee_id: IDS.W1, job_id: IDS.J4, rating: 5, comment: 'Reliable worker' },
    expect: { anon: 401, worker: 403, otherWorker: 403, employer: OK, otherEmployer: 403, admin: 403 },
  },
  { method: 'post', path: '/api/reports', body: { reported_job_id: IDS.J3, reason: 'spam', description: 'Looks fake' }, expect: AUTHED },
  { method: 'get', path: '/api/reports/my', expect: AUTHED },
  { method: 'post', path: '/api/verification/resubmit', expect: { anon: 401, worker: 409, otherWorker: 409, employer: 409, otherEmployer: 409, admin: 403 } },

  // ---- public profiles ----
  {
    method: 'get',
    path: `/api/public/workers/${IDS.W1}`,
    expect: { anon: 401, worker: 403, otherWorker: 403, employer: OK, otherEmployer: 403, admin: 403 },
  },
  { method: 'get', path: `/api/public/employers/${IDS.E1}`, expect: PUBLIC },

  // ---- notifications ----
  { method: 'get', path: '/api/notifications', expect: AUTHED },
  {
    method: 'put',
    path: `/api/notifications/${IDS.N1}/read`,
    expect: { anon: 401, worker: OK, otherWorker: DENY, employer: DENY, otherEmployer: DENY, admin: DENY },
  },
  { method: 'put', path: '/api/notifications/read-all', expect: AUTHED },

  // ---- connections (retired in Wave 2: contact unlocks replace them) ----
  { method: 'post', path: '/api/connections/create', body: { worker_id: IDS.W1, employer_id: IDS.E1 }, expect: REMOVED },
  { method: 'get', path: `/api/connections/check?worker_id=${IDS.W1}&employer_id=${IDS.E1}`, expect: REMOVED },

  // ---- public catalogue ----
  { method: 'get', path: '/api/public/stats', expect: PUBLIC },
  { method: 'get', path: '/api/public/cities?q=pu', expect: PUBLIC },
  { method: 'get', path: '/api/public/jobs', expect: PUBLIC },
  { method: 'get', path: `/api/public/jobs/${IDS.J1}`, expect: PUBLIC },
  { method: 'get', path: '/api/public/faq', expect: PUBLIC },
  { method: 'get', path: '/api/public/testimonials', expect: PUBLIC },
  { method: 'get', path: '/api/public/employer-logos', expect: PUBLIC },
  { method: 'get', path: '/api/public/salary-insights?city=Pune', expect: PUBLIC },
  { method: 'get', path: '/api/public/seo/page?path=/jobs-in-pune', expect: PUBLIC },
  // A page that fits the grammar but names no known city is still data (status 404 inside), so 200 for everyone.
  { method: 'get', path: '/api/public/seo/page?path=/jobs-in-nowhere-city', expect: PUBLIC },

  // ---- payments & subscriptions ----
  { method: 'get', path: '/api/payments/packs', expect: PUBLIC },
  { method: 'post', path: '/api/payments/create-order', body: { pack_id: 'pack_5' }, expect: EMPLOYER_ONLY },
  {
    method: 'post',
    path: '/api/payments/verify',
    body: { razorpay_order_id: IDS.ORDER_E1, razorpay_payment_id: 'pay_mock_1', razorpay_signature: 'mock' },
    expect: { ...EMPLOYER_ONLY, otherEmployer: [400, 404] },
  },
  { method: 'get', path: '/api/payments/credits', expect: EMPLOYER_ONLY },
  { method: 'get', path: '/api/subscriptions/plans', expect: PUBLIC },
  { method: 'get', path: '/api/subscriptions/my', expect: EMPLOYER_ONLY },
  { method: 'post', path: '/api/subscriptions/subscribe', body: { plan: 'free' }, expect: EMPLOYER_ONLY },

  // ---- interviews ----
  {
    method: 'post',
    path: '/api/interviews/schedule',
    body: { application_id: IDS.APP1, interview_type: 'call', scheduled_at: future() },
    expect: EMPLOYER_OWNER,
  },
  { method: 'get', path: '/api/interviews/my', expect: AUTHED },
  { method: 'put', path: `/api/interviews/${IDS.I1}/status`, body: { status: 'completed' }, expect: EMPLOYER_OWNER },
  {
    method: 'get',
    path: `/api/interviews/${IDS.I1}`,
    expect: { anon: 401, worker: OK, otherWorker: 403, employer: OK, otherEmployer: 403, admin: OK },
  },

  // ---- job alerts ----
  { method: 'get', path: '/api/job-alerts/preferences', expect: WORKER_ONLY },
  { method: 'put', path: '/api/job-alerts/preferences', body: { cities: ['Pune'], frequency: 'daily' }, expect: WORKER_ONLY },
  { method: 'post', path: '/api/job-alerts/check', expect: WORKER_ONLY },

  // ---- private documents ----
  {
    method: 'get',
    path: `/api/documents/signed-url?user_id=${IDS.W1}&kind=aadhaar_front`,
    expect: { anon: 401, worker: OK, otherWorker: 403, employer: 403, otherEmployer: 403, admin: OK },
  },
];

runAuthzMatrix(ROUTES);

export { ROUTES };
