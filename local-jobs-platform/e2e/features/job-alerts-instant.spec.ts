import path from 'node:path';
import { expect, test, type Page, type Route } from '@playwright/test';

const API = 'http://api.test';
const SHOTS = '/Users/mividevops/Desktop/D/job-portal-streams/_artifacts/w2e-3';
const LANGUAGES = ['hi', 'en'] as const;
type Lang = (typeof LANGUAGES)[number];

const WORKER = { id: 'w-1', phone: '9999900001', role: 'worker', name: 'Asha', verificationStatus: 'approved', createdAt: '', updatedAt: '' };
const EMPLOYER = { id: 'e-1', phone: '9999900002', role: 'employer', name: 'Quick Mart', verificationStatus: 'approved', createdAt: '', updatedAt: '' };

const ago = (hours: number) => new Date(Date.now() - hours * 3600 * 1000).toISOString();

/** The server renders these in the recipient's language (templates.ts); the inbox shows them as stored. */
const COPY = {
  en: {
    approved: { title: 'Your job is live', message: 'Delivery Rider is now live. Workers can see it and apply.' },
    rejected: { title: 'Job not approved', message: 'Cashier was not approved: Asks for a fee' },
    alert: { title: 'New job for you', message: 'Delivery Rider in Indore, 3.4 km away.' },
    inbox: 'Alerts',
  },
  hi: {
    approved: { title: 'आपकी नौकरी लाइव हो गई', message: 'Delivery Rider अब लाइव है। कामगार इसे देख सकते हैं और आवेदन कर सकते हैं।' },
    rejected: { title: 'नौकरी मंज़ूर नहीं हुई', message: 'Cashier मंज़ूर नहीं हुई: Asks for a fee' },
    alert: { title: 'आपके लिए नई नौकरी', message: 'Delivery Rider, Indore, 3.4 किमी दूर।' },
    inbox: 'सूचनाएँ',
  },
} as const;

const JOB = {
  id: 'job-1', title: 'Delivery Rider', status: 'open', city: 'Indore', location: 'Vijay Nagar', employment_type: 'full-time',
  salary_min: 12000, salary_max: 15000, salary_type: 'monthly', description: 'Deliver orders around Vijay Nagar.', required_skills: ['driving'],
  employer: { business_name: 'Quick Mart', is_verified: true },
};

type Handler = (url: URL, route: Route) => unknown;

async function mockNetwork(page: Page, handlers: Record<string, Handler | unknown>) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.origin !== API) return route.abort();
    const handler = handlers[`${route.request().method()} ${url.pathname}`] ?? handlers[url.pathname];
    if (typeof handler === 'function') return (handler as Handler)(url, route);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: handler === undefined ? [] : handler }) });
  });
}

async function open(page: Page, user: typeof WORKER | typeof EMPLOYER, lang: Lang, url: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ([u, language]) => {
      localStorage.setItem('app-storage', JSON.stringify({ state: { language }, version: 0 }));
      localStorage.setItem('auth-storage', JSON.stringify({ state: { user: u, token: 'access-e2e', refreshToken: 'refresh-e2e', isAuthenticated: true }, version: 0 }));
    },
    [user, lang] as const,
  );
  await page.goto(url);
}

const shot = (page: Page, name: string, lang: Lang) => page.screenshot({ path: path.join(SHOTS, `${name}-${lang}-390.png`), fullPage: true, animations: 'disabled' });

for (const lang of LANGUAGES) {
  test.describe(`job approval notices and instant alerts (${lang})`, () => {
    test('the employer inbox shows the job-approved and job-rejected notices and opens the job', async ({ page }) => {
      const copy = COPY[lang];
      await mockNetwork(page, {
        '/api/auth/me': EMPLOYER,
        '/api/notifications': [
          { id: 'n1', type: 'job_approved', ...copy.approved, is_read: false, link: '/employer/jobs/job-1/applications', metadata: { jobId: 'job-1', template: 'job_approved' }, created_at: ago(1) },
          { id: 'n2', type: 'job_rejected', ...copy.rejected, is_read: true, link: '/employer/jobs', metadata: { jobId: 'job-2', template: 'job_rejected' }, created_at: ago(5) },
        ],
        'PUT /api/notifications/n1/read': { success: true },
        '/api/jobs/job-1': JOB,
        '/api/employers/jobs/job-1/applications': [],
        '/api/payments/credits': { credits_remaining: 4, credits_used: 1, transactions: [] },
        '/api/reviews/pending': [],
      });
      await open(page, EMPLOYER, lang, './notifications');

      await expect(page.getByRole('heading', { name: copy.inbox })).toBeVisible();
      await expect(page.getByText(copy.approved.message)).toBeVisible();
      await expect(page.getByText(copy.rejected.message)).toBeVisible();
      await shot(page, 'job-approved-inbox', lang);

      await page.getByRole('link', { name: new RegExp(copy.approved.title) }).click();
      await expect(page).toHaveURL(/\/employer\/jobs\/job-1\/applications$/);
    });

    test('an instant alert opens the job it announces', async ({ page }) => {
      const copy = COPY[lang];
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        '/api/notifications': [
          { id: 'n1', type: 'job_alert_instant', ...copy.alert, is_read: false, link: '/worker/jobs/job-1', metadata: { jobId: 'job-1', distanceKm: 3.4, template: 'job_alert_instant' }, created_at: ago(0.1) },
        ],
        'PUT /api/notifications/n1/read': { success: true },
        '/api/jobs/job-1': JOB,
        '/api/workers/profile': { full_name: 'Asha', city: 'Indore', verification_status: 'approved' },
        '/api/workers/applications': [],
        '/api/saved-jobs': [],
      });
      await open(page, WORKER, lang, './notifications');
      await expect(page.getByText(copy.alert.message)).toBeVisible();
      await shot(page, 'job-alert-inbox', lang);

      await page.getByRole('link', { name: new RegExp(copy.alert.title) }).click();
      await expect(page).toHaveURL(/\/worker\/jobs\/job-1$/);
      await expect(page.getByRole('heading', { name: 'Delivery Rider' }).first()).toBeVisible();
      await shot(page, 'job-alert-deep-link', lang);
    });
  });
}
