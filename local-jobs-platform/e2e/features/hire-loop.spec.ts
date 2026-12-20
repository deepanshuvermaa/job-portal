import path from 'node:path';
import { expect, test, type Page, type Route } from '@playwright/test';

const API = 'http://api.test';
const SHOTS = '/Users/mividevops/Desktop/D/job-portal-streams/_artifacts/w2-c';
const LANGUAGES = ['en', 'hi'] as const;
type Lang = (typeof LANGUAGES)[number];

const WORKER = { id: 'w-1', phone: '9999900001', role: 'worker', name: 'Asha', verificationStatus: 'approved', createdAt: '', updatedAt: '' };
const EMPLOYER = { id: 'e-1', phone: '9999900002', role: 'employer', name: 'Quick Mart', verificationStatus: 'approved', createdAt: '', updatedAt: '' };

const DAY = 86_400_000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

const JOBS = [
  { id: 'job-1', title: 'Delivery Rider', city: 'Indore', status: 'open', salary_min: 12000, salary_max: 15000, salary_type: 'monthly', employment_type: 'full-time', created_at: iso(-DAY), distance_km: 3, employer: { business_name: 'Quick Mart', is_verified: true } },
  { id: 'job-2', title: 'Shop Helper', city: 'Indore', status: 'open', salary_min: 9000, salary_max: 11000, salary_type: 'monthly', employment_type: 'full-time', created_at: iso(-2 * DAY), distance_km: 11.6, employer: { business_name: 'Sharma Stores' } },
];

const APPLICATION = {
  id: 'app-1',
  job_id: 'job-1',
  worker_id: 'w-1',
  status: 'shortlisted',
  created_at: iso(-3 * DAY),
  applied_at: iso(-3 * DAY),
  status_updated_at: iso(-DAY),
  hired_at: null,
  hire_confirmed_by_employer_at: iso(-3_600_000),
  hire_confirmed_by_worker_at: null,
  interview: { id: 'int-1', scheduled_at: iso(2 * DAY), status: 'scheduled', worker_response: 'pending' },
  jobs: { id: 'job-1', title: 'Delivery Rider', city: 'Indore', salary_min: 12000, salary_max: 15000, employer_name: 'Quick Mart' },
};

const INTERVIEW = {
  id: 'int-1',
  application_id: 'app-1',
  job_id: 'job-1',
  interview_type: 'in-person',
  scheduled_at: iso(2 * DAY),
  duration_minutes: 30,
  location: 'Shop 4, Vijay Nagar, Indore',
  status: 'scheduled',
  worker_response: 'pending',
  job: { id: 'job-1', title: 'Delivery Rider' },
  employer: { business_name: 'Quick Mart' },
  worker: { full_name: 'Asha Verma' },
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

const reply = (route: Route, data: unknown, pagination?: unknown) =>
  route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data, pagination }) });

async function open(page: Page, user: typeof WORKER | typeof EMPLOYER, lang: Lang, url: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ([u, language]) => {
      localStorage.setItem('app-storage', JSON.stringify({ state: { language }, version: 0 }));
      localStorage.setItem('auth-storage', JSON.stringify({ state: { user: u, token: 'access-e2e', refreshToken: 'refresh-e2e', isAuthenticated: true }, version: 0 }));
    },
    [user, lang] as const
  );
  await page.goto(url);
}

const shot = (page: Page, name: string, lang: Lang) => page.screenshot({ path: path.join(SHOTS, `${name}-${lang}.png`), fullPage: true, animations: 'disabled' });

/** No step label overlaps its neighbour or is clipped, and text stays at 16 px (dates 14 px). */
async function expectTimelineLegible(page: Page, lang: Lang) {
  const list = page.getByRole('list', { name: lang === 'hi' ? 'आवेदन कहाँ तक पहुँचा' : 'Application progress' });
  const labels = await list.locator('li > div:last-child > span:first-child').evaluateAll((nodes) =>
    nodes.map((n) => {
      const r = n.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, clipped: n.scrollWidth > n.clientWidth, font: parseFloat(getComputedStyle(n).fontSize) };
    })
  );
  expect(labels).toHaveLength(4);
  for (const [i, a] of labels.entries()) {
    expect(a.clipped).toBe(false);
    expect(a.font).toBeGreaterThanOrEqual(16);
    for (const b of labels.slice(i + 1)) {
      const apart = a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5;
      expect(apart).toBe(true);
    }
  }
  const dates = await list.locator('li > div:last-child > span:nth-child(2)').evaluateAll((nodes) => nodes.map((n) => parseFloat(getComputedStyle(n).fontSize)));
  for (const size of dates) expect(size).toBeGreaterThanOrEqual(14);
}

for (const lang of LANGUAGES) {
  test.describe(`hire loop (${lang})`, () => {
    test('feed: radius chips and distance on every card', async ({ page }) => {
      const searches: string[] = [];
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        '/api/workers/profile': { full_name: 'Asha', city: 'Indore', verification_status: 'approved' },
        '/api/public/jobs': (url: URL, route: Route) => {
          searches.push(url.search);
          return reply(route, JOBS, { page: 1, totalPages: 1 });
        },
      });
      await open(page, WORKER, lang, './worker/jobs');
      await expect(page.getByText('Delivery Rider').first()).toBeVisible();
      // The feed starts from the profile city within 20 km.
      expect(searches.some((q) => new URLSearchParams(q).get('city') === 'Indore' && new URLSearchParams(q).get('radius_km') === '20')).toBe(true);
      await expect(page.getByText(lang === 'hi' ? '3 किमी दूर' : '3 km away')).toBeVisible();
      await expect(page.getByText(lang === 'hi' ? '12 किमी दूर' : '12 km away')).toBeVisible();
      const chip = page.getByRole('button', { name: lang === 'hi' ? '5 किमी' : '5 km', exact: true });
      await expect(chip).toBeVisible();
      await chip.click();
      await page.getByRole('button', { name: lang === 'hi' ? 'नौकरी खोजें' : 'Search jobs' }).click();
      await expect.poll(() => searches.some((q) => new URLSearchParams(q).get('radius_km') === '5')).toBe(true);
      await shot(page, 'feed-radius', lang);
    });

    test('worker: interview card answers and calendar link', async ({ page }) => {
      const answers: unknown[] = [];
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        '/api/workers/applications': [APPLICATION],
        '/api/interviews/my': [INTERVIEW],
        '/api/reviews/pending': [],
        'POST /api/interviews/int-1/respond': (_url: URL, route: Route) => {
          answers.push(route.request().postDataJSON());
          return reply(route, {});
        },
      });
      await open(page, WORKER, lang, './worker/applications');
      await expect(page.getByRole('link', { name: lang === 'hi' ? 'कैलेंडर में जोड़ें' : 'Add to calendar' })).toBeVisible();
      await shot(page, 'interview-card', lang);
      await page.getByRole('button', { name: lang === 'hi' ? 'दूसरा समय माँगें' : 'Ask for another time' }).click();
      await page.getByRole('button', { name: lang === 'hi' ? 'शाम' : 'Evening' }).click();
      await shot(page, 'interview-reschedule', lang);
      await page.getByRole('button', { name: lang === 'hi' ? 'समय माँगें' : 'Send request', exact: true }).click();
      await expect.poll(() => answers).toEqual([{ response: 'reschedule_requested', note: lang === 'hi' ? 'शाम' : 'Evening' }]);
    });

    test('worker: hire request is one tap, with the timeline on real data', async ({ page }) => {
      const confirmed: string[] = [];
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        '/api/workers/applications': [APPLICATION],
        '/api/interviews/my': [],
        'POST /api/applications/app-1/confirm-hire': (url: URL, route: Route) => {
          confirmed.push(url.pathname);
          return reply(route, { outcome: 'hired', job_filled: false });
        },
      });
      await open(page, WORKER, lang, './worker/applications');
      await expect(page.getByText(lang === 'hi' ? 'Quick Mart आपको Delivery Rider की नौकरी पर रखना चाहते हैं' : 'Quick Mart wants to hire you for Delivery Rider')).toBeVisible();
      await expect(page.getByRole('list', { name: lang === 'hi' ? 'आवेदन कहाँ तक पहुँचा' : 'Application progress' }).getByRole('listitem')).toHaveCount(4);
      await expectTimelineLegible(page, lang);
      await shot(page, 'hire-prompt-worker', lang);
      await page.getByRole('button', { name: lang === 'hi' ? 'हाँ, जॉइन करूँगा/करूँगी' : 'Yes, I will join' }).click();
      await expect.poll(() => confirmed).toEqual(['/api/applications/app-1/confirm-hire']);
    });

    test('employer: waiting for the worker, then confirm; review sheet after a week', async ({ page }) => {
      const applicant = {
        id: 'app-1',
        status: 'shortlisted',
        created_at: iso(-3 * DAY),
        hire_confirmed_by_employer_at: iso(-3_600_000),
        hire_confirmed_by_worker_at: null,
        interview: null,
        worker_profiles: { full_name: 'Asha Verma', city: 'Indore', experience_years: 3, skills: ['driving'] },
      };
      await mockNetwork(page, {
        '/api/auth/me': EMPLOYER,
        '/api/employers/jobs/job-1/applications': [applicant],
        '/api/jobs/job-1': JOBS[0],
        '/api/payments/credits': { credits_remaining: 4, credits_used: 1, transactions: [] },
        '/api/reviews/pending': [{ application_id: 'app-9', job_id: 'job-1', job_title: 'Delivery Rider', reviewee_id: 'w-9', reviewee_name: 'Ramesh' }],
      });
      await open(page, EMPLOYER, lang, './employer/jobs/job-1/applications');
      await expect(page.getByText(lang === 'hi' ? 'Asha Verma की हामी का इंतज़ार' : 'Waiting for Asha Verma to say yes')).toBeVisible();
      await expect(page.getByRole('dialog')).toBeVisible();
      await shot(page, 'review-prompt', lang);
      await page.getByRole('button', { name: lang === 'hi' ? 'बाद में' : 'Maybe later' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await shot(page, 'hire-waiting-employer', lang);
    });

    test('employer: no-show returns the credit', async ({ page }) => {
      const reported: string[] = [];
      const past = { ...INTERVIEW, scheduled_at: iso(-4 * 3_600_000), worker_response: 'accepted' };
      await mockNetwork(page, {
        '/api/auth/me': EMPLOYER,
        '/api/payments/credits': { credits_remaining: 4, credits_used: 1, transactions: [] },
        '/api/interviews/my': [past],
        'POST /api/interviews/int-1/no-show': (url: URL, route: Route) => {
          reported.push(url.pathname);
          return reply(route, { refunded: true });
        },
      });
      await open(page, EMPLOYER, lang, './employer/interviews');
      await expect(page.getByText(lang === 'hi' ? 'उम्मीदवार आएँगे' : 'The candidate will come')).toBeVisible();
      await shot(page, 'interview-employer', lang);
      await page.getByRole('button', { name: lang === 'hi' ? 'नहीं आए' : 'Did not come' }).click();
      await page.getByRole('dialog').getByRole('button', { name: lang === 'hi' ? 'नहीं आए' : 'Did not come' }).click();
      await expect.poll(() => reported).toEqual(['/api/interviews/int-1/no-show']);
      await expect(page.getByText(lang === 'hi' ? 'दर्ज हो गया। आपका 1 क्रेडिट वापस आ गया।' : 'Noted. 1 credit is back in your account.')).toBeVisible();
    });
  });
}
