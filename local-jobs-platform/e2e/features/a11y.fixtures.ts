import type { Page, Route } from '@playwright/test';

export const API = 'http://api.test';
export type Role = 'worker' | 'employer' | 'admin';

const user = (id: string, role: Role, name: string, verificationStatus = 'approved') => ({ id, phone: '9999900001', role, name, verificationStatus, createdAt: '', updatedAt: '' });
export const USERS: Record<Role, ReturnType<typeof user>> = {
  worker: user('w-1', 'worker', 'Asha'),
  employer: user('e-1', 'employer', 'Quick Mart'),
  admin: user('a-1', 'admin', 'Admin'),
};

const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const ahead = (ms: number) => new Date(Date.now() + ms).toISOString();

const EMPLOYER = { business_name: 'Quick Mart', is_verified: true, verification_status: 'approved', city: 'Indore' };
const JOB = {
  id: 'job-1', title: 'Delivery Rider', city: 'Indore', status: 'open', description: 'Deliver orders around Vijay Nagar.',
  salary_min: 12000, salary_max: 15000, salary_type: 'monthly', employment_type: 'full-time', created_at: ago(DAY), distance_km: 3,
  vacancies: 2, required_skills: ['Bike', 'Licence'], benefits: ['Food'], employer: EMPLOYER, employer_profiles: EMPLOYER,
};
const JOBS = [JOB, { ...JOB, id: 'job-2', title: 'Shop Helper', salary_min: 9000, salary_max: 11000, distance_km: 11.6, created_at: ago(2 * DAY) }];
const APPLICATION = {
  id: 'app-1', job_id: 'job-1', worker_id: 'w-1', status: 'shortlisted', created_at: ago(3 * DAY), applied_at: ago(3 * DAY),
  status_updated_at: ago(DAY), interview: { id: 'int-1', scheduled_at: ahead(2 * DAY), status: 'scheduled', worker_response: 'pending' },
  jobs: { id: 'job-1', title: 'Delivery Rider', city: 'Indore', salary_min: 12000, salary_max: 15000, employer_name: 'Quick Mart' },
  job: { id: 'job-1', title: 'Delivery Rider' },
  worker: { user_id: 'w-1', full_name: 'Asha Verma', city: 'Indore', skills: ['Driver'], experience_years: 2, verification_status: 'approved' },
};
const WORKER_PROFILE = { user_id: 'w-1', full_name: 'Asha Verma', city: 'Indore', state: 'Madhya Pradesh', skills: ['delivery', 'driver'], experience_years: 2, verification_status: 'approved', bio: 'Two years of delivery work.', average_rating: 4.5, total_ratings: 6 };
const EMPLOYER_PROFILE = { user_id: 'e-1', business_name: 'Quick Mart', business_type: 'shop', city: 'Indore', state: 'Madhya Pradesh', contact_person: 'Raj', contact_phone: '9999900002', verification_status: 'approved', description: 'Grocery delivery.', average_rating: 4.2, total_hires: 5 };
const INTERVIEW = { id: 'int-1', application_id: 'app-1', job_id: 'job-1', interview_type: 'in-person', scheduled_at: ahead(2 * DAY), duration_minutes: 30, location: 'Shop 4, Vijay Nagar, Indore', status: 'scheduled', worker_response: 'pending', job: { id: 'job-1', title: 'Delivery Rider' }, employer: { business_name: 'Quick Mart' }, worker: { full_name: 'Asha Verma' } };
const NOTIFICATIONS = [
  { id: 'n1', type: 'application_shortlisted', title: 'You are shortlisted', message: 'Quick Mart shortlisted you.', is_read: false, link: '/worker/applications', metadata: {}, created_at: ago(3_600_000) },
  { id: 'n2', type: 'account_verified', title: 'Account verified', message: 'Your account is verified.', is_read: true, link: '/worker/dashboard', metadata: {}, created_at: ago(30 * 3_600_000) },
];
const QUEUE = [{ id: 'e-9', user_id: 'e-9', business_name: 'Sharma Traders', business_type: 'company', city: 'Indore', state: 'Madhya Pradesh', phone: '9811100001', gst_number: null, pan_number: null, gst_certificate_url: null, business_license_url: null, pan_card_url: null, is_reverification: false, queued_at: ago(30 * 3_600_000), age_hours: 30, sla: 'amber' }];
const USER_360 = {
  account: { id: 'e-9', phone: '9811100001', email: null, role: 'employer', is_active: true, language: 'hi', created_at: '2026-11-02T10:00:00Z', deleted_at: null, deletion_requested_at: null, anonymised_at: null, terms_version: '2026-12-draft', whatsapp_opt_in: true, admin_role: null },
  profile: { business_name: 'Sharma Traders', city: 'Indore', verification_status: 'pending' }, activity_kind: 'jobs',
  activity: [{ id: 'j1', title: 'Delivery Rider', status: 'open', city: 'Indore', created_at: '2026-12-10T10:00:00Z' }],
  payments: [], ledger: [], unlocks: [], reports: [], audit: [],
};
const SUGGESTED = [
  { user_id: 'w-2', full_name: 'Ravi Kumar', city: 'Indore', skills: ['driver', 'delivery'], experience_years: 3, photo_url: null, verification_status: 'approved', score: 86, tier: 'good', reasons: { skills: { matched: 2, near: 0, of: 2 }, job_type: 'same', distance_km: 2.4, pay: 'fits', experience: 'meets' }, invited_at: null, unlocked: false },
  { user_id: 'w-3', full_name: 'Sunil Yadav', city: 'Indore', skills: ['helper'], experience_years: 1, photo_url: null, verification_status: 'approved', score: 61, tier: 'close', reasons: { skills: { matched: 0, near: 1, of: 2 }, job_type: 'similar', distance_km: 7.9, pay: 'close' }, invited_at: ago(DAY), unlocked: false },
];
const REVIEWS = [
  { id: 'rv-1', rating: 5, comment: 'Paid on time and treated us well.', review_type: 'worker_to_employer', created_at: ago(2 * DAY), hidden: false, job_title: 'Delivery Rider', reviewer_name: 'Asha Verma', reviewee_name: 'Quick Mart' },
  { id: 'rv-2', rating: 1, comment: 'Rude message.', review_type: 'employer_to_worker', created_at: ago(5 * DAY), hidden: true, job_title: 'Shop Helper', reviewer_name: 'Quick Mart', reviewee_name: 'Ravi Kumar' },
];
const BILLING_STATUS_FREE = { employer_payments: false, worker_payments: false, free_active_job_limit: 10 };
/** Employers pay (credits and plans on sale). Specs of the paid flows must serve it: with no answer the status stays unknown (m1). */
export const BILLING_STATUS_PAID = { employer_payments: true, worker_payments: false, free_active_job_limit: 10 };
const REPORT = { id: 'r1', reason: 'fraud', status: 'pending', description: 'Asked for money.', reporter_id: 'w-1', reported_user_id: 'e-9', created_at: ago(DAY) };

/** The /jobs-in-indore city page as GET /api/public/seo/page builds it. */
const SEO_LISTING = {
  kind: 'listing', lang: 'en', status: 200, robots: 'index,follow',
  title: 'Jobs in Indore | LocalJobs', description: 'Open jobs in Indore.', h1: `${JOBS.length} Jobs in Indore`,
  canonical: 'https://example.com/jobs-in-indore', alternates: { en: 'https://example.com/jobs-in-indore', hi: 'https://example.com/hi/jobs-in-indore' },
  breadcrumbs: [{ label: 'Home', path: '/' }, { label: 'Jobs in Indore', path: '/jobs-in-indore' }],
  faq: [{ q: 'How do I apply?', a: 'Open a job and tap Apply. You do not need a CV.' }],
  clusters: [{ key: 'work', title: 'Jobs in Indore by work', links: [{ label: 'Delivery Jobs in Indore', path: '/delivery-jobs-in-indore', count: JOBS.length }] }],
  jsonLd: [], filter: { city: 'Indore' }, total: JOBS.length,
  city: { slug: 'indore', name: 'Indore', name_hi: 'इंदौर', state: 'Madhya Pradesh' },
};

/** Fixtures keyed by API path. Anything not listed answers an empty list, which every screen renders as its empty state. */
const FIXTURES: Record<string, unknown> = {
  '/api/auth/me': null, // set per role in answer()
  '/api/public/stats': { jobs: 120, workers: 900, employers: 80 },
  '/api/public/jobs': JOBS,
  '/api/public/seo/page': SEO_LISTING,
  '/api/workers/jobs/recommended': JOBS,
  '/api/workers/saved-jobs': JOBS.slice(0, 1),
  '/api/jobs/job-1': JOB,
  '/api/workers/jobs/job-1/is-applied': { isApplied: false },
  '/api/workers/jobs/job-1/is-saved': { isSaved: false },
  '/api/workers/profile': WORKER_PROFILE,
  '/api/workers/applications': [APPLICATION],
  '/api/employers/profile': EMPLOYER_PROFILE,
  '/api/employers/jobs': JOBS,
  '/api/employers/jobs/job-1/applications': [APPLICATION],
  '/api/employers/jobs/job-1/analytics': { job: { ...JOB, expiry_date: ahead(20 * DAY) }, applicationStats: { pending: 4, shortlisted: 3, hired: 1, rejected: 1, withdrawn: 0 }, totalApplications: 9, totalViews: 120 },
  '/api/employers/workers/browse': [{ user_id: 'w-2', full_name: 'Ravi Kumar', city: 'Indore', skills: ['driver'], experience_years: 3, verification_status: 'approved', minimum_salary: 12000 }],
  '/api/employers/templates': [{ id: 't-1', template_name: 'Delivery Rider', title: 'Delivery Rider', city: 'Indore', salary_min: 12000, salary_max: 15000 }],
  '/api/public/workers/w-2': { user_id: 'w-2', full_name: 'Ravi Kumar', city: 'Indore', skills: ['driver'], experience_years: 3, verification_status: 'approved', contact_unlocked: false, phone: null },
  '/api/public/employers/e-2': { profile: { user_id: 'e-2', business_name: 'Sharma Stores', city: 'Indore', verification_status: 'approved', total_hires: 4 }, activeJobs: JOBS },
  '/api/payments/packs': [{ id: 'pack_5', credits: 5, price: 149, per_credit: 29.8 }, { id: 'pack_15', credits: 15, price: 399, per_credit: 26.6 }],
  '/api/payments/credits': { credits_remaining: 3, credits_used: 2, transactions: [] },
  '/api/subscriptions/plans': [{ id: 'free', name: 'Free', price: 0, credits_per_month: 3, max_active_jobs: 1, features: [] }, { id: 'starter', name: 'Starter', price: 499, credits_per_month: 20, max_active_jobs: 5, features: [] }],
  '/api/subscriptions/my': { plan: 'free', status: 'active', is_free: true },
  '/api/interviews/my': [INTERVIEW],
  '/api/notifications': NOTIFICATIONS,
  '/api/notifications/preferences': { whatsapp_enabled: true, push_enabled: false, quiet_hours_start: null, quiet_hours_end: null },
  '/api/job-alerts/preferences': { is_active: false, categories: [], cities: [] },
  '/api/reports/my': [REPORT],
  '/api/reviews/pending': [],
  '/api/account/consent': { current_version: '2026-12-draft', accepted_version: '2026-12-draft', needs_reconsent: false },
  '/api/unlocks': [],
  '/api/employers/jobs/job-1/suggested-workers': SUGGESTED,
  '/api/workers/invites': JOBS.slice(0, 1),
  '/api/admin/billing': { settings: { employer_payments_enabled: false, worker_payments_enabled: false, free_active_job_limit: 10 }, readiness: { razorpay_keys: false, webhook_secret: false, mock: true }, impact: { employers_total: 312, employers_with_zero_credits: 40, active_paid_subscriptions: 3 }, updated_by_name: 'Admin', updated_at: ago(2 * DAY) },
  '/api/admin/reviews': REVIEWS,
  '/api/admin/me': { role: 'super_admin', permissions: ['dashboard.view', 'queues.view', 'verification.decide', 'jobs.moderate', 'reports.handle', 'users.view', 'users.ban', 'audit.view', 'reviews.moderate', 'billing.manage', 'content.manage'] },
  '/api/admin/dashboard': { totalWorkers: 1240, totalEmployers: 312, totalJobs: 508, totalApplications: 4410 },
  '/api/admin/queues': { employer_verification: { total: 1, age_hours: 30, sla: 'amber' }, worker_id_check: { total: 0, age_hours: 0, sla: 'ok' }, flagged_jobs: { total: 0, age_hours: 0, sla: 'ok' }, reports: { total: 1, age_hours: 2, sla: 'ok' } },
  '/api/admin/queues/employer_verification': QUEUE,
  '/api/admin/jobs/all': JOBS,
  '/api/admin/reports': [REPORT],
  '/api/admin/users': [{ id: 'e-9', phone: '9811100001', role: 'employer', name: 'Sharma Traders', is_active: true, created_at: ago(30 * DAY) }],
  '/api/admin/users/e-9/360': USER_360,
  // A made-up entry for the screen test only; production never ships sample testimonials.
  '/api/admin/testimonials': [{ id: 'tm-1', quote: 'Test quote for the accessibility run.', quote_hindi: 'सुलभता जाँच के लिए नमूना वाक्य।', author_name: 'Test Person', author_role: 'Delivery rider', author_company: 'Testpur', photo_url: null, is_active: true, display_order: 0, created_at: ago(DAY) }],
  '/api/admin/audit-logs': [{ id: 'l1', admin_id: 'a-1', admin_phone: '9999900099', action: 'verify_employer', target_type: 'user', target_id: 'e-8', created_at: ago(5 * 3_600_000) }],
};

/** Answers http://api.test with the fixtures above (`overrides` replace some by API path); every other outside request is aborted. */
export async function mockApi(page: Page, role: Role | null, overrides: Record<string, unknown> = {}) {
  const fixtures = { ...FIXTURES, ...overrides };
  await page.route('**/*', (route: Route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.origin !== API) return route.abort();
    const data = url.pathname === '/api/auth/me' ? (role ? USERS[role] : null) : fixtures[url.pathname];
    const body = { success: true, data: data ?? [], pagination: { page: 1, limit: 20, total: 2, totalPages: 1 } };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

/** The launch state: employers do not pay yet, so the public pricing page shows its free banner. */
export const FREE_LAUNCH = { '/api/billing/status': BILLING_STATUS_FREE };

/** Employers pay: packs and plans are on sale. */
export const PAID_BILLING = { '/api/billing/status': BILLING_STATUS_PAID };

/** Opens at 390 px in the given language, signed in as `role` (or signed out). */
export async function openAs(page: Page, role: Role | null, language: 'en' | 'hi', path: string, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ([u, lang]) => {
      localStorage.setItem('app-storage', JSON.stringify({ state: { language: lang }, version: 0 }));
      if (u) localStorage.setItem('auth-storage', JSON.stringify({ state: { user: u, token: 'access-e2e', refreshToken: 'refresh-e2e', isAuthenticated: true }, version: 0 }));
    },
    [role ? USERS[role] : null, language] as const
  );
  await mockApi(page, role, overrides);
  await page.goto(path);
}
