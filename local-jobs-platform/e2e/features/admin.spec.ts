import { expect, test, type Page, type Route } from '@playwright/test';

const API = 'http://api.test';
const SHOTS = '/Users/mividevops/Desktop/D/job-portal-streams/_artifacts/w2-d';

const ADMIN = { id: 'a-1', phone: '9999900099', role: 'admin', name: 'Admin', verificationStatus: 'approved', createdAt: '', updatedAt: '' };
const WORKER = { id: 'w-1', phone: '9999900001', role: 'worker', name: 'Asha', verificationStatus: 'approved', createdAt: '', updatedAt: '' };
const EMPLOYER = { id: 'e-1', phone: '9999900002', role: 'employer', name: 'Quick Mart', verificationStatus: 'pending', createdAt: '', updatedAt: '' };

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const PERMISSIONS = ['dashboard.view', 'queues.view', 'verification.decide', 'jobs.moderate', 'reports.handle', 'reviews.moderate', 'users.view', 'users.ban', 'users.delete', 'audit.view'];

const EMPLOYER_QUEUE = [
  { id: 'e-9', user_id: 'e-9', business_name: 'Sharma Traders', business_type: 'company', city: 'Indore', state: 'Madhya Pradesh', phone: '9811100001', gst_number: '23ABCDE1234F1Z5', pan_number: 'ABCDE1234F', gst_certificate_url: null, business_license_url: null, pan_card_url: null, is_reverification: true, queued_at: hoursAgo(60), age_hours: 60, sla: 'red' },
  { id: 'e-8', user_id: 'e-8', business_name: 'Gupta Kirana Store', business_type: 'individual', city: 'Bhopal', state: 'Madhya Pradesh', phone: '9811100002', gst_number: null, pan_number: null, gst_certificate_url: null, business_license_url: null, pan_card_url: null, is_reverification: false, queued_at: hoursAgo(30), age_hours: 30, sla: 'amber' },
  { id: 'e-7', user_id: 'e-7', business_name: 'Raj Courier', business_type: 'company', city: 'Ujjain', state: 'Madhya Pradesh', phone: '9811100003', gst_number: '23FGHIJ5678K1Z5', pan_number: 'FGHIJ5678K', gst_certificate_url: null, business_license_url: null, pan_card_url: null, is_reverification: false, queued_at: hoursAgo(3), age_hours: 3, sla: 'ok' },
];

const USER_360 = {
  account: { id: 'e-9', phone: '9811100001', email: null, role: 'employer', is_active: true, language: 'hi', created_at: '2026-11-02T10:00:00Z', deleted_at: null, deletion_requested_at: null, anonymised_at: null, terms_version: '2026-12-draft', whatsapp_opt_in: true, admin_role: null, banned_at: null, deleted_by: null, sign_in: { state: 'active', restore_until: null } },
  profile: { business_name: 'Sharma Traders', city: 'Indore', verification_status: 'pending', verified_at: '2026-11-05T10:00:00Z', gst_number: '23ABCDE1234F1Z5', pan_number: 'ABCDE1234F' },
  activity_kind: 'jobs',
  activity: [{ id: 'j1', title: 'Delivery Rider', status: 'open', city: 'Indore', created_at: '2026-12-10T10:00:00Z' }, { id: 'j2', title: 'Shop Helper', status: 'draft', city: 'Indore', created_at: '2026-12-18T10:00:00Z' }],
  payments: [{ id: 'p1', amount: 399, credits: 15, plan: null, status: 'completed', created_at: '2026-12-01T10:00:00Z' }],
  ledger: [{ id: 'l1', delta: 15, balance_after: 15, reason: 'purchase', created_at: '2026-12-01T10:00:00Z' }, { id: 'l2', delta: -1, balance_after: 14, reason: 'interview_spend', created_at: '2026-12-03T10:00:00Z' }],
  unlocks: [],
  reports: [{ id: 'r1', reason: 'fraud', status: 'pending', reporter_id: 'w-1', reported_user_id: 'e-9', created_at: '2026-12-19T10:00:00Z' }],
  audit: [{ id: 'a1', admin_id: null, action: 'employer_reverification_required', created_at: '2026-12-19T09:00:00Z' }],
  interviews: [],
  invites: [],
  reviews: [],
  notes: [],
  verification_history: [],
};

type Handler = (url: URL, route: Route) => unknown;

async function mockNetwork(page: Page, handlers: Record<string, Handler | unknown>) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.origin !== API) return route.abort();
    const handler = handlers[`${route.request().method()} ${url.pathname}`] ?? handlers[url.pathname];
    if (typeof handler === 'function') return (handler as Handler)(url, route);
    const body = handler === undefined ? { success: true, data: [] } : { success: true, data: handler };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

async function start(page: Page, user: object, lang: 'en' | 'hi', width: number) {
  await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
  await page.addInitScript(([u, l]) => {
    localStorage.setItem('app-storage', JSON.stringify({ state: { language: l }, version: 0 }));
    localStorage.setItem('auth-storage', JSON.stringify({ state: { user: u, token: 'access-e2e', refreshToken: 'refresh-e2e', isAuthenticated: true }, version: 0 }));
  }, [user, lang] as const);
}

const adminApi = (extra: Record<string, unknown> = {}) => ({
  '/api/auth/me': ADMIN,
  '/api/admin/me': { role: 'super_admin', permissions: PERMISSIONS },
  '/api/admin/dashboard': { totalWorkers: 1240, totalEmployers: 312, totalJobs: 508, totalApplications: 4410 },
  '/api/admin/queues': {
    employer_verification: { total: 3, age_hours: 60, sla: 'red' },
    worker_id_check: { total: 5, age_hours: 30, sla: 'amber' },
    flagged_jobs: { total: 2, age_hours: 4, sla: 'ok' },
    reports: { total: 1, age_hours: 2, sla: 'ok' },
  },
  '/api/admin/queues/employer_verification': EMPLOYER_QUEUE,
  '/api/admin/users/e-9/360': USER_360,
  '/api/admin/audit-logs': [
    { id: 'l1', admin_id: 'a-1', admin_phone: '9999900099', action: 'verify_employer', target_type: 'user', target_id: 'e-8', created_at: hoursAgo(5) },
    { id: 'l2', admin_id: null, admin_phone: null, action: 'employer_reverification_required', target_type: 'user', target_id: 'e-9', created_at: hoursAgo(20) },
    { id: 'l3', admin_id: 'a-1', admin_phone: '9999900099', action: 'ban_user', target_type: 'user', target_id: 'w-4', created_at: hoursAgo(48) },
  ],
  ...extra,
});

for (const lang of ['en', 'hi'] as const) {
  test(`admin console (${lang}): overview, queues, user 360, audit`, async ({ page }) => {
    await mockNetwork(page, adminApi());
    for (const width of [390, 1440]) {
      await start(page, ADMIN, lang, width);
      for (const [path, name] of [['dashboard', 'overview'], ['queues', 'queues'], ['users/e-9', 'user360'], ['audit', 'audit']] as const) {
        await page.goto(`./admin/${path}`);
        await expect(page.locator('h1')).toBeVisible();
        if (name === 'queues') await expect(page.getByText('Sharma Traders')).toBeVisible();
        if (name === 'user360') await expect(page.getByRole('heading', { name: 'Sharma Traders' })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await page.screenshot({ path: `${SHOTS}/admin-${name}-${lang}-${width}.png`, fullPage: true });
      }
    }
  });
}

test('queue: a rejection needs a reason, then goes to the server with it', async ({ page }) => {
  const sent: unknown[] = [];
  await mockNetwork(page, adminApi({
    'POST /api/admin/queues/employer_verification/decisions': (_u: URL, route: Route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: { decided: ['e-8'], skipped: [] } }) });
    },
  }));
  await start(page, ADMIN, 'en', 390);
  await page.goto('./admin/queues');
  await page.getByRole('checkbox', { name: 'Select Gupta Kirana Store' }).check();
  await page.getByRole('button', { name: 'Reject 1' }).click();
  const dialog = page.getByRole('dialog', { name: 'Why are you rejecting?' });
  await dialog.getByRole('button', { name: 'Reject 1' }).click();
  await expect(dialog.getByText('Choose a reason or write one.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Documents are not clear' }).click();
  await dialog.getByRole('button', { name: 'Reject 1' }).click();
  await expect.poll(() => sent).toEqual([{ ids: ['e-8'], decision: 'reject', reason_code: 'docs_unclear' }]);
});

test('the sidebar shows on desktop and the audit log is hidden from support', async ({ page }) => {
  await mockNetwork(page, adminApi({ '/api/admin/me': { role: 'support', permissions: ['dashboard.view', 'queues.view', 'reports.handle', 'users.view'] } }));
  await start(page, ADMIN, 'en', 1440);
  await page.goto('./admin/dashboard');
  const nav = page.getByRole('navigation', { name: 'Admin menu' });
  await expect(nav.getByRole('link', { name: 'Review queues' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Audit log' })).toHaveCount(0);
  expect((await nav.boundingBox())?.width).toBeLessThan(300);
});

for (const lang of ['en', 'hi'] as const) {
  test(`legal pages (${lang})`, async ({ page }) => {
    await mockNetwork(page, {});
    await start(page, WORKER, lang, 390);
    for (const [path, name] of [['terms', 'terms'], ['privacy', 'privacy'], ['refund-policy', 'refund'], ['grievance', 'grievance']] as const) {
      await page.goto(`./${path}`);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.getByText(/2026-12-draft/)).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/legal-${name}-${lang}-390.png`, fullPage: true });
    }
    await page.goto('./grievance');
    await expect(page.locator('mark', { hasText: '[GRIEVANCE_OFFICER_NAME]' })).toBeVisible();
  });

  test(`re-consent prompt and account screen (${lang})`, async ({ page }) => {
    const accepted: unknown[] = [];
    const stale = { current_version: '2026-12-draft', accepted_version: '2025-01', accepted_at: null, whatsapp_opt_in: false, needs_reconsent: true };
    await mockNetwork(page, {
      '/api/auth/me': WORKER,
      '/api/account/consent': stale,
      'POST /api/account/consent': (_u: URL, route: Route) => {
        accepted.push(route.request().postDataJSON());
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: { ...stale, accepted_version: '2026-12-draft', needs_reconsent: false } }) });
      },
      '/api/workers/profile': { full_name: 'Asha', city: 'Indore', verification_status: 'approved' },
    });
    await start(page, WORKER, lang, 390);
    await page.goto('./worker/dashboard');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/reconsent-${lang}-390.png` });
    await dialog.getByRole('button').nth(-2).click();
    await expect.poll(() => accepted).toEqual([{ terms_version: '2026-12-draft', whatsapp_opt_in: false }]);
    await expect(dialog).toHaveCount(0);
    await page.goto('./account');
    await expect(page.locator('h1')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/account-${lang}-390.png`, fullPage: true });
  });
}

test('an employer sent back for re-check sees why', async ({ page }) => {
  await mockNetwork(page, {
    '/api/auth/me': EMPLOYER,
    '/api/employers/profile': { user_id: 'e-1', business_name: 'Quick Mart', verification_status: 'pending', reverification_needed: true, city: 'Indore' },
    '/api/account/consent': { current_version: '2026-12-draft', accepted_version: '2026-12-draft', accepted_at: null, whatsapp_opt_in: false, needs_reconsent: false },
  });
  await start(page, EMPLOYER, 'en', 390);
  await page.goto('./employer/profile');
  await expect(page.getByRole('status')).toContainText('We are checking your business again');
  await page.screenshot({ path: `${SHOTS}/employer-reverification-en-390.png`, fullPage: true });
});
