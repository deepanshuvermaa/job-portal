import { expect, test, type Page, type Route } from '@playwright/test';
import { BILLING_STATUS_PAID } from './features/a11y.fixtures';

const API = 'http://api.test';

const WORKER = { id: 'w-1', phone: '9999900001', role: 'worker', name: 'Asha', verificationStatus: 'approved', createdAt: '', updatedAt: '' };
const EMPLOYER = { id: 'e-1', phone: '9999900002', role: 'employer', name: 'Quick Mart', verificationStatus: 'approved', createdAt: '', updatedAt: '' };

const JOB = {
  id: 'job-1',
  title: 'Delivery Rider',
  city: 'Indore',
  status: 'open',
  salary_min: 12000,
  salary_max: 15000,
  salary_type: 'monthly',
  employment_type: 'full-time',
  created_at: '2026-12-18T10:00:00Z',
  employer: { business_name: 'Quick Mart' },
};

type Handler = (url: URL, route: Route) => unknown;

/** Answers http://api.test with fixtures and aborts every other outside request. */
async function mockNetwork(page: Page, handlers: Record<string, Handler | unknown>) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.origin !== API) return route.abort();
    const key = `${route.request().method()} ${url.pathname}`;
    const handler = handlers[key] ?? handlers[url.pathname];
    if (typeof handler === 'function') return (handler as Handler)(url, route);
    const data = handler === undefined ? [] : handler;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
  });
}

/** Starts signed in, in English, as a given user. */
async function signIn(page: Page, user: typeof WORKER | typeof EMPLOYER) {
  await page.addInitScript((u) => {
    localStorage.setItem('app-storage', JSON.stringify({ state: { language: 'en' }, version: 0 }));
    localStorage.setItem(
      'auth-storage',
      JSON.stringify({ state: { user: u, token: 'access-e2e', refreshToken: 'refresh-e2e', isAuthenticated: true }, version: 0 })
    );
  }, user);
}

test('landing page renders without contacting a real backend', async ({ page }) => {
  await mockNetwork(page, { '/api/public/stats': { jobs: 120, workers: 900, employers: 80 } });
  await page.goto('./');
  // A first visit is in Hindi (the default language), and the landing copy needs no dictionary download.
  await expect(page.getByRole('heading', { level: 1, name: 'अपने शहर में नौकरी पाएँ' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toHaveCount(0);
});

test('routes other than the landing page are loaded on demand', async ({ page }) => {
  await mockNetwork(page, {});
  await page.addInitScript(() => localStorage.setItem('app-storage', JSON.stringify({ state: { language: 'en' }, version: 0 })));
  const scripts: string[] = [];
  page.on('response', (r) => r.url().endsWith('.js') && scripts.push(r.url()));

  await page.goto('./');
  const landingScripts = scripts.length;
  await page.goto('./terms');
  await expect(page.getByRole('heading', { name: 'Terms of use' })).toBeVisible();
  expect(scripts.some((s) => /LegalPage-.*\.js$/.test(s))).toBe(true);
  expect(scripts.length).toBeGreaterThan(landingScripts);
});

test('old login links go to phone login and keep the query string', async ({ page }) => {
  await mockNetwork(page, {});
  await page.goto('./auth/login?next=%2Fworker%2Fjobs');
  await expect(page).toHaveURL(/\/auth\/phone\?next=%2Fworker%2Fjobs$/);
});

test('worker: job feed → job details → report', async ({ page }) => {
  await signIn(page, WORKER);
  const searches: string[] = [];
  await mockNetwork(page, {
    '/api/auth/me': WORKER,
    '/api/public/jobs': (url: URL, route: Route) => {
      searches.push(url.search);
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [JOB], pagination: { page: 1, totalPages: 1 } }),
      });
    },
    '/api/jobs/job-1': JOB,
    '/api/workers/jobs/job-1/is-applied': { isApplied: false },
    '/api/workers/jobs/job-1/is-saved': { isSaved: false },
    '/api/workers/profile': { full_name: 'Asha', city: 'Indore', verification_status: 'approved' },
  });

  await page.goto('./worker/jobs');
  await expect(page.getByText('Delivery Rider').first()).toBeVisible();
  // The feed starts from the city in the worker's profile.
  expect(searches.some((q) => new URLSearchParams(q).get('city') === 'Indore')).toBe(true);
  await page.getByRole('link', { name: 'View job' }).first().click();
  await expect(page).toHaveURL(/\/worker\/jobs\/job-1$/);
  await expect(page.getByText('Never pay money to get a job')).toBeVisible();
  await expect(page.getByText('9876543210')).toHaveCount(0);

  await page.getByRole('link', { name: 'Report this job' }).click();
  await expect(page).toHaveURL(/\/report\/job\/job-1$/);
});

test('employer: buying credits hands the server order to Razorpay', async ({ page }) => {
  await signIn(page, EMPLOYER);
  let orderBody: unknown = null;
  await mockNetwork(page, {
    '/api/auth/me': EMPLOYER,
    // Paid mode: credit packs are only on sale while employers pay.
    '/api/billing/status': BILLING_STATUS_PAID,
    '/api/payments/packs': [
      { id: 'pack_5', credits: 5, price: 149, per_credit: 29.8 },
      { id: 'pack_15', credits: 15, price: 399, per_credit: 26.6 },
    ],
    '/api/payments/credits': { credits_remaining: 0, credits_used: 0, transactions: [] },
    '/api/subscriptions/plans': [],
    '/api/subscriptions/my': { plan: 'free', status: 'active', is_free: true },
    'POST /api/payments/create-order': (_url: URL, route: Route) => {
      orderBody = route.request().postDataJSON();
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: { orderId: 'order_e2e', key: 'rzp_test_e2e' } }) });
    },
  });

  // Registered after mockNetwork: Playwright tries the most recently added route first.
  await page.route('https://checkout.razorpay.com/v1/checkout.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.Razorpay = function (options) { window.__rzp = options; return { open: function () { window.__rzpOpened = true; }, on: function () {} }; };`,
    })
  );
  await page.goto('./employer/pricing');
  await page.getByText('15 credits').click();
  await page.getByRole('button', { name: /Pay ₹399/ }).click();

  await expect.poll(() => page.evaluate(() => (globalThis as unknown as { __rzpOpened?: boolean }).__rzpOpened)).toBe(true);
  const options = await page.evaluate(() => (globalThis as unknown as { __rzp: { order_id: string; key: string } }).__rzp);
  expect(options.order_id).toBe('order_e2e');
  expect(options.key).toBe('rzp_test_e2e');
  expect(orderBody).toEqual({ pack_id: 'pack_15' });
});

test('confirm dialog: Escape cancels, Enter on the confirm button confirms', async ({ page }) => {
  await signIn(page, EMPLOYER);
  const statusUpdates: unknown[] = [];
  await mockNetwork(page, {
    '/api/auth/me': EMPLOYER,
    '/api/payments/credits': { credits_remaining: 2, credits_used: 1, transactions: [] },
    '/api/interviews/my': [
      {
        id: 'int-1',
        application_id: 'app-1',
        job_id: 'job-1',
        interview_type: 'in-person',
        scheduled_at: '2030-01-10T05:30:00Z',
        duration_minutes: 30,
        status: 'scheduled',
        worker: { full_name: 'Ramesh' },
        job: { id: 'job-1', title: 'Delivery Rider' },
      },
    ],
    'PUT /api/interviews/int-1/status': (_url: URL, route: Route) => {
      statusUpdates.push(route.request().postDataJSON());
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: {} }) });
    },
  });

  await page.goto('./employer/interviews');
  await page.getByRole('button', { name: 'Cancel interview' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cancel this interview?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(statusUpdates).toEqual([]);

  await page.getByRole('button', { name: 'Cancel interview' }).click();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Cancel interview' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => statusUpdates).toEqual([{ status: 'cancelled' }]);
});
