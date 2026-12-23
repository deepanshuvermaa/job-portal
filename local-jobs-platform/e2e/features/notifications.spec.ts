import { expect, test, type Page, type Route } from '@playwright/test';

const API = 'http://api.test';
const SHOTS = 'test-results/screenshots/w2-a';

const WORKER = { id: 'w-1', phone: '9999900001', role: 'worker', name: 'Asha', verificationStatus: 'approved', createdAt: '', updatedAt: '' };

/** Noon in India: the browser clock is pinned here, so "today" and "yesterday" hold at any hour the suite runs. */
const NOW = Date.parse('2026-12-01T12:00:00+05:30');
const ago = (hours: number) => new Date(NOW - hours * 3600 * 1000).toISOString();

const COPY = {
  en: {
    alerts: 'Alerts',
    today: 'Today',
    yesterday: 'Yesterday',
    settings: 'Alert settings',
    notes: [
      { title: 'You are shortlisted', message: 'Quick Mart shortlisted you for Delivery Rider.' },
      { title: 'Interview in 2 hours', message: 'Your Delivery Rider interview starts at 4:30 pm.' },
      { title: 'Payment received', message: 'Your account is verified.' },
    ],
    whatsapp: 'WhatsApp messages',
    quiet: 'Quiet hours',
    saved: 'Saved',
  },
  hi: {
    alerts: 'सूचनाएँ',
    today: 'आज',
    yesterday: 'कल',
    settings: 'सूचना सेटिंग',
    notes: [
      { title: 'आप शॉर्टलिस्ट हुए', message: 'Quick Mart ने Delivery Rider के लिए आपको शॉर्टलिस्ट किया है।' },
      { title: '2 घंटे में इंटरव्यू', message: 'Delivery Rider का इंटरव्यू 4:30 pm पर शुरू होगा।' },
      { title: 'खाता सत्यापित हुआ', message: 'आपका खाता सत्यापित हो गया है।' },
    ],
    whatsapp: 'WhatsApp पर मैसेज',
    quiet: 'शांत समय',
    saved: 'सेव हो गया',
  },
} as const;

const inbox = (lang: 'en' | 'hi') => [
  { id: 'n1', type: 'application_shortlisted', ...COPY[lang].notes[0], is_read: false, link: '/worker/applications', metadata: {}, created_at: ago(1) },
  { id: 'n2', type: 'interview_reminder_2h', ...COPY[lang].notes[1], is_read: false, link: '/worker/applications', metadata: {}, created_at: ago(2) },
  { id: 'n3', type: 'account_verified', ...COPY[lang].notes[2], is_read: true, link: '/worker/dashboard', metadata: {}, created_at: ago(30) },
];

// The 'Saved' bottom-nav tab shares the word, so match the toast by its status role.
const toastWith = (page: Page) => (text: string) => page.getByRole('status').filter({ hasText: text });

type Handler = (url: URL, route: Route) => unknown;

async function mockNetwork(page: Page, handlers: Record<string, Handler | unknown>) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.origin !== API) return route.abort();
    const handler = handlers[`${route.request().method()} ${url.pathname}`] ?? handlers[url.pathname];
    if (typeof handler === 'function') return (handler as Handler)(url, route);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: handler ?? [] }) });
  });
}

async function startAs(page: Page, lang: 'en' | 'hi') {
  await page.addInitScript(
    ([language, user]) => {
      localStorage.setItem('app-storage', JSON.stringify({ state: { language }, version: 0 }));
      localStorage.setItem('auth-storage', JSON.stringify({ state: { user, token: 'access-e2e', refreshToken: 'refresh-e2e', isAuthenticated: true }, version: 0 }));
    },
    [lang, WORKER] as const,
  );
}

test.use({ viewport: { width: 390, height: 844 } });

for (const lang of ['hi', 'en'] as const) {
  test.describe(`notifications (${lang})`, () => {
    test(`inbox is grouped by day with an unread dot and deep links`, async ({ page }) => {
      const read: string[] = [];
      await startAs(page, lang);
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        '/api/notifications': inbox(lang),
        'PUT /api/notifications/n1/read': (_url: URL, route: Route) => {
          read.push('n1');
          return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: { success: true } }) });
        },
        '/api/workers/applications': [],
      });
      await page.clock.setFixedTime(NOW);
      await page.goto('./notifications');

      const copy = COPY[lang];
      await expect(page.getByRole('heading', { name: copy.alerts })).toBeVisible();
      await expect(page.getByRole('heading', { name: copy.today })).toBeVisible();
      await expect(page.getByRole('heading', { name: copy.yesterday })).toBeVisible();
      await expect(page.getByText(copy.notes[0].message)).toBeVisible();
      await expect(page.locator('.sr-only', { hasText: lang === 'hi' ? 'बिना पढ़ी' : 'Unread' })).toHaveCount(2);
      await page.screenshot({ path: `${SHOTS}/inbox-${lang}-390.png`, fullPage: true });

      await page.getByRole('link', { name: new RegExp(copy.notes[0].title) }).click();
      await expect(page).toHaveURL(/\/worker\/applications$/);
      expect(read).toEqual(['n1']);
    });

    test(`empty inbox names a next step`, async ({ page }) => {
      await startAs(page, lang);
      await mockNetwork(page, { '/api/auth/me': WORKER, '/api/notifications': [] });
      await page.goto('./notifications');
      await expect(page.getByRole('link', { name: lang === 'hi' ? 'नौकरी ढूँढें' : 'Find jobs' })).toBeVisible();
    });

    test(`preferences autosave the chosen channels and quiet hours with one toast`, async ({ page }) => {
      const saves: unknown[] = [];
      let saved: unknown = null;
      await startAs(page, lang);
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        'GET /api/notifications/preferences': { whatsapp: false, push: true, sms_fallback: true, quiet_start: '21:00', quiet_end: '08:00' },
        'PUT /api/notifications/preferences': (_url: URL, route: Route) => {
          saved = route.request().postDataJSON();
          saves.push(saved);
          return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: saved }) });
        },
      });
      await page.goto('./notifications/settings');

      const copy = COPY[lang];
      const toast = toastWith(page);
      await expect(page.getByRole('heading', { name: copy.quiet })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/preferences-${lang}-390.png`, fullPage: true });

      await page.getByRole('button', { name: copy.whatsapp }).click();
      await page.getByRole('button', { name: lang === 'hi' ? 'रात 10 से सुबह 7' : '10 pm to 7 am' }).click();
      await expect(toast(copy.saved)).toBeVisible();
      await expect(toast(copy.saved)).toHaveCount(1);
      await page.screenshot({ path: `${SHOTS}/preferences-saved-${lang}-390.png`, fullPage: true });
      expect(saves).toHaveLength(1);
      expect(saved).toEqual({ whatsapp: true, push: true, sms_fallback: true, quiet_start: '22:00', quiet_end: '07:00' });
    });

    test(`a failed autosave rolls the chip back and says so`, async ({ page }) => {
      await startAs(page, lang);
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        'GET /api/notifications/preferences': { whatsapp: false, push: true, sms_fallback: true, quiet_start: '21:00', quiet_end: '08:00' },
        'PUT /api/notifications/preferences': (_url: URL, route: Route) =>
          route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'x', code: 'INTERNAL' }) }),
      });
      await page.goto('./notifications/settings');
      const toast = toastWith(page);
      const chip = page.getByRole('button', { name: COPY[lang].whatsapp });
      await chip.click();
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      await expect(chip).toHaveAttribute('aria-pressed', 'false');
      await expect(toast(COPY[lang].saved)).toHaveCount(0);
    });
  });
}

test('the push prompt never shows on first load (push is off without a configured key)', async ({ page }) => {
  await startAs(page, 'en');
  await mockNetwork(page, { '/api/auth/me': WORKER, '/api/workers/applications': [{ id: 'a1' }], '/api/workers/profile': { full_name: 'Asha' } });
  await page.goto('./worker/applications');
  await expect(page.getByRole('region', { name: 'Turn on notifications?' })).toHaveCount(0);
});
