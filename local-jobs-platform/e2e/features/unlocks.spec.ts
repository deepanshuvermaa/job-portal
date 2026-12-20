import { expect, test, type Page, type Route } from '@playwright/test';
import { BILLING_STATUS_PAID } from './a11y.fixtures';

/**
 * W2-B: contact unlock, the out-of-credits sheet and the invoices list, with a mocked API.
 * Screenshots at 390 px in Hindi and English go to _artifacts/w2-b.
 */
const API = 'http://api.test';
const SHOTS = '/Users/mividevops/Desktop/D/job-portal-streams/_artifacts/w2-b';
const EMPLOYER = { id: 'e-1', phone: '9999900002', role: 'employer', name: 'Quick Mart', verificationStatus: 'approved', createdAt: '', updatedAt: '' };
const APPLICANT = {
  id: 'app-1',
  worker_id: 'w-1',
  status: 'pending',
  created_at: '2026-12-19T10:00:00Z',
  cover_letter: null,
  expected_salary: 14000,
  worker_profiles: { full_name: 'Ramesh Kumar', city: 'Indore', state: 'Madhya Pradesh', skills: ['Driving', 'Delivery'], experience_years: 3, verification_status: 'approved' },
};
const PACKS = [
  { id: 'pack_5', credits: 5, price: 149, per_credit: 29.8 },
  { id: 'pack_15', credits: 15, price: 399, per_credit: 26.6 },
];
const INVOICES = [
  { id: 'inv-2', invoice_no: 'LJ/2026-27/000042', plan: 'starter', credits: 15, total_paise: 49_900, issued_at: '2026-12-18T05:00:00Z', pdf_ready: true },
  { id: 'inv-1', invoice_no: 'LJ/2026-27/000017', plan: null, credits: 5, total_paise: 14_900, issued_at: '2026-12-02T05:00:00Z', pdf_ready: false },
];
const LEDGER = [
  { id: 'l-3', delta: -1, balance_after: 4, reason: 'contact_unlock', created_at: '2026-12-19T09:00:00Z' },
  { id: 'l-2', delta: 5, balance_after: 5, reason: 'payment', created_at: '2026-12-18T05:00:00Z' },
  { id: 'l-1', delta: 2, balance_after: 0, reason: 'free_monthly', created_at: '2026-12-01T00:05:00Z' },
];

type Handler = (url: URL, route: Route) => unknown;
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function mockNetwork(page: Page, handlers: Record<string, Handler | unknown>) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.origin !== API) return route.abort();
    const handler = handlers[`${route.request().method()} ${url.pathname}`] ?? handlers[url.pathname];
    if (typeof handler === 'function') return (handler as Handler)(url, route);
    return json(route, { success: true, data: handler === undefined ? [] : handler });
  });
}

async function start(page: Page, lang: 'en' | 'hi') {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ([u, language]) => {
      localStorage.setItem('app-storage', JSON.stringify({ state: { language }, version: 0 }));
      localStorage.setItem('auth-storage', JSON.stringify({ state: { user: u, token: 'access-e2e', refreshToken: 'refresh-e2e', isAuthenticated: true }, version: 0 }));
    },
    [EMPLOYER, lang] as const
  );
}

const shot = (page: Page, name: string, lang: string) => page.screenshot({ path: `${SHOTS}/${name}-${lang}.png`, fullPage: false });

function applicantsApi(world: { balance: number; unlocked: boolean }) {
  return {
    '/api/auth/me': EMPLOYER,
    // Paid mode: the unlock button names its credit cost and an empty balance opens the buy sheet.
    '/api/billing/status': BILLING_STATUS_PAID,
    '/api/jobs/job-1': { id: 'job-1', title: 'Delivery Rider', status: 'open' },
    '/api/employers/jobs/job-1/applications': [APPLICANT],
    '/api/payments/packs': PACKS,
    '/api/payments/credits': (_u: URL, route: Route) =>
      json(route, { success: true, data: { credits_remaining: world.balance, credits_used: 0, transactions: [] } }),
    'GET /api/unlocks': (_u: URL, route: Route) => json(route, { success: true, data: { worker_ids: world.unlocked ? ['w-1'] : [] } }),
    'GET /api/unlocks/w-1': (_u: URL, route: Route) =>
      world.unlocked
        ? json(route, { success: true, data: { phone: '9000000001', whatsapp_url: 'https://wa.me/919000000001' } })
        : json(route, { success: false, code: 'FORBIDDEN', error: 'Unlock this contact first' }, 403),
  };
}

for (const lang of ['hi', 'en'] as const) {
  test(`unlock flow on an applicant card (${lang})`, async ({ page }) => {
    await start(page, lang);
    const world = { balance: 3, unlocked: false };
    const unlockCalls: unknown[] = [];
    await mockNetwork(page, {
      ...applicantsApi(world),
      'POST /api/unlocks': (_u: URL, route: Route) => {
        unlockCalls.push(route.request().postDataJSON());
        world.balance -= 1;
        world.unlocked = true;
        return json(route, { success: true, data: { unlock_id: 'u-1', already: false } }, 201);
      },
    });
    await page.goto('./employer/jobs/job-1/applications');
    const unlock = page.getByRole('button', { name: lang === 'en' ? 'Unlock contact (1 credit)' : 'संपर्क खोलें (1 क्रेडिट)' });
    await expect(unlock).toBeVisible();
    await expect(page.getByText(lang === 'en' ? 'You have 3 credits' : 'आपके पास 3 क्रेडिट हैं')).toBeVisible();
    await unlock.scrollIntoViewIfNeeded();
    await shot(page, 'unlock-locked', lang);

    await unlock.click();
    await expect(page.getByRole('link', { name: /9000000001/ })).toHaveAttribute('href', 'tel:9000000001');
    await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/919000000001');
    await page.getByRole('link', { name: 'WhatsApp' }).scrollIntoViewIfNeeded();
    await shot(page, 'unlock-unlocked', lang);
    expect(unlockCalls).toEqual([{ worker_id: 'w-1', application_id: 'app-1' }]);
  });

  test(`out of credits opens a bottom sheet, buys, then unlocks (${lang})`, async ({ page }) => {
    await start(page, lang);
    const world = { balance: 0, unlocked: false };
    let unlockAttempts = 0;
    await mockNetwork(page, {
      ...applicantsApi(world),
      'POST /api/unlocks': (_u: URL, route: Route) => {
        unlockAttempts += 1;
        if (world.balance < 1) return json(route, { success: false, code: 'INSUFFICIENT_CREDITS', error: 'no credits' }, 402);
        world.balance -= 1;
        world.unlocked = true;
        return json(route, { success: true, data: { unlock_id: 'u-1', already: false } }, 201);
      },
      'POST /api/payments/create-order': { orderId: 'order_e2e', key: 'rzp_test_e2e' },
      'POST /api/payments/verify': (_u: URL, route: Route) => {
        world.balance += 5;
        return json(route, { success: true, data: { credits_added: 5, plan: null } });
      },
    });
    await page.route('https://checkout.razorpay.com/v1/checkout.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `window.Razorpay = function (o) { return { open: function () { o.handler({ razorpay_order_id: o.order_id, razorpay_payment_id: 'pay_e2e', razorpay_signature: 'sig' }); }, on: function () {} }; };`,
      })
    );
    await page.goto('./employer/jobs/job-1/applications');
    await page.getByRole('button', { name: lang === 'en' ? 'Unlock contact (1 credit)' : 'संपर्क खोलें (1 क्रेडिट)' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('₹149', { exact: true })).toBeVisible();
    expect(unlockAttempts).toBe(0);
    await shot(page, 'out-of-credits-sheet', lang);

    await sheet.getByRole('button', { name: /₹149/ }).click();
    await expect(page.getByRole('link', { name: /9000000001/ })).toBeVisible();
    await expect(sheet).toHaveCount(0);
    expect(unlockAttempts).toBe(1);
  });

  test(`credits screen shows history and invoices (${lang})`, async ({ page }) => {
    await start(page, lang);
    const paged = (rows: unknown[]) => (_u: URL, route: Route) =>
      json(route, { success: true, data: rows, pagination: { page: 1, limit: 10, total: rows.length, totalPages: 1 } });
    await mockNetwork(page, {
      '/api/auth/me': EMPLOYER,
      '/api/payments/packs': PACKS,
      '/api/payments/credits': { credits_remaining: 4, credits_used: 1, transactions: [] },
      '/api/payments/ledger': paged(LEDGER),
      '/api/payments/invoices': paged(INVOICES),
      '/api/subscriptions/plans': [],
      '/api/subscriptions/my': { plan: 'free', status: 'active', is_free: true },
    });
    await page.goto('./employer/pricing');
    await expect(page.getByText('LJ/2026-27/000042')).toBeVisible();
    await expect(page.getByText(lang === 'en' ? 'Contact unlocked' : 'संपर्क खोला')).toBeVisible();
    await page.getByText('LJ/2026-27/000042').scrollIntoViewIfNeeded();
    await shot(page, 'invoices', lang);
    await page.getByText(lang === 'en' ? 'Credit history' : 'क्रेडिट का हिसाब').scrollIntoViewIfNeeded();
    await shot(page, 'credit-history', lang);
  });
}
