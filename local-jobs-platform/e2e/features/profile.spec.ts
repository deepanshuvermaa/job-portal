import { expect, test, type Page, type Route } from '@playwright/test';

const API = 'http://api.test';
const SHOTS = '/Users/mividevops/Desktop/D/job-portal-streams/_artifacts/w2e-1';

const WORKER = { id: 'w-1', phone: '9999900001', role: 'worker', name: 'Asha', verificationStatus: 'approved', createdAt: '', updatedAt: '' };
const EMPLOYER = { ...WORKER, id: 'e-1', role: 'employer', name: 'Sharma Store' };

const COPY = {
  en: { saved: 'Saved', night: 'Night', hindi: 'Hindi', marathi: 'Marathi', fresher: 'Fresher', next: 'Add your photo', go: 'Do it now', record: 'Start recording', stop: 'Stop', gstReview: 'our team checks your business again' },
  hi: { saved: 'सेव हो गया', night: 'रात', hindi: 'हिंदी', marathi: 'मराठी', fresher: 'फ्रेशर (नया)', next: 'अपनी फ़ोटो जोड़ें', go: 'अभी करें', record: 'रिकॉर्डिंग शुरू करें', stop: 'रोकें', gstReview: 'दोबारा जाँचेगी' },
} as const;

const EMPTY_WORKER = {
  full_name: 'Asha Devi', contact_phone: '9876543210', city: 'Pune', state: 'Maharashtra', skills: [], experience_years: 0,
  completion: { percent: 20, missing: ['photo', 'skills', 'experience', 'minimum_salary', 'joining', 'shift', 'languages', 'locality', 'voice_intro'] },
};
const HALF_WORKER = {
  ...EMPTY_WORKER, skills: ['cook'], experience_band: '1_3', experience_years: 1, minimum_salary: 12000, joining_days: '7', shift: 'day',
  photo_url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
  completion: { percent: 60, missing: ['languages', 'locality', 'voice_intro'] },
};
const EMPLOYER_PROFILE = {
  user_id: 'e-1', business_name: 'Sharma Store', business_type: 'shop', contact_phone: '9876543210', city: 'Agra', state: 'UP',
  verification_status: 'approved', completion: { percent: 45, missing: ['address', 'pincode', 'locality', 'gst_number', 'pan_number', 'business_proof', 'logo', 'description'] },
};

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

async function startAs(page: Page, lang: 'en' | 'hi', user: typeof WORKER) {
  await page.addInitScript(
    ([language, account]) => {
      localStorage.setItem('app-storage', JSON.stringify({ state: { language }, version: 0 }));
      localStorage.setItem('auth-storage', JSON.stringify({ state: { user: account, token: 'access-e2e', refreshToken: 'refresh-e2e', isAuthenticated: true }, version: 0 }));
    },
    [lang, user] as const,
  );
}

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const chipNamed = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const toastWith = (page: Page) => (text: string) => page.getByRole('status').filter({ hasText: text });

test.use({ viewport: { width: 390, height: 844 } });

for (const lang of ['hi', 'en'] as const) {
  const copy = COPY[lang];

  test.describe(`profile completion (${lang})`, () => {
    test('an empty worker profile asks for the photo first and shows the next step', async ({ page }) => {
      await startAs(page, lang, WORKER);
      await mockNetwork(page, { '/api/auth/me': WORKER, 'GET /api/workers/profile': EMPTY_WORKER });
      await page.goto('./worker/profile/edit');

      await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20');
      await expect(page.getByText(copy.next)).toBeVisible();
      await expect(page.getByRole('button', { name: copy.go })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/worker-empty-${lang}-390.png`, fullPage: true });
      await page.getByRole('progressbar').locator('xpath=ancestor::div[contains(@class,"card")][1]').screenshot({ path: `${SHOTS}/next-step-card-${lang}-390.png` });
    });

    test('a half-filled worker profile shows the saved choices', async ({ page }) => {
      await startAs(page, lang, WORKER);
      await mockNetwork(page, { '/api/auth/me': WORKER, 'GET /api/workers/profile': HALF_WORKER });
      await page.goto('./worker/profile/edit');

      await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
      await expect(page.getByRole('button', { name: lang === 'hi' ? '1 से 3 साल' : '1 to 3 years' })).toHaveAttribute('aria-pressed', 'true');
      await page.screenshot({ path: `${SHOTS}/worker-half-${lang}-390.png`, fullPage: true });
    });

    test('chips autosave as one request with one toast, and the bar follows the server', async ({ page }) => {
      const saves: unknown[] = [];
      await startAs(page, lang, WORKER);
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        'GET /api/workers/profile': EMPTY_WORKER,
        'PUT /api/workers/profile': (_url: URL, route: Route) => {
          saves.push(route.request().postDataJSON());
          return json(route, 200, { success: true, data: { message: 'Profile updated', completion: { percent: 35, missing: ['photo'] } } });
        },
      });
      await page.goto('./worker/profile/edit');

      await chipNamed(page, copy.night).click();
      await chipNamed(page, copy.hindi).click();
      await chipNamed(page, copy.marathi).click();
      await expect(chipNamed(page, copy.night)).toHaveAttribute('aria-pressed', 'true');
      await expect(toastWith(page)(copy.saved)).toBeVisible();
      await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '35');
      expect(saves).toEqual([{ shift: 'night', languages: ['hi', 'mr'] }]);
      await page.screenshot({ path: `${SHOTS}/worker-autosaved-${lang}-390.png`, fullPage: true });
    });

    test('a failed autosave rolls the chip back and does not say saved', async ({ page }) => {
      await startAs(page, lang, WORKER);
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        'GET /api/workers/profile': EMPTY_WORKER,
        'PUT /api/workers/profile': (_url: URL, route: Route) => json(route, 500, { success: false, error: 'x', code: 'INTERNAL' }),
      });
      await page.goto('./worker/profile/edit');

      const chip = chipNamed(page, copy.fresher);
      await chip.click();
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      await expect(chip).toHaveAttribute('aria-pressed', 'false');
      await expect(toastWith(page)(copy.saved)).toHaveCount(0);
      await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20');
    });

    test('the next-step button scrolls to the missing section and focuses it', async ({ page }) => {
      await startAs(page, lang, WORKER);
      await mockNetwork(page, { '/api/auth/me': WORKER, 'GET /api/workers/profile': { ...EMPTY_WORKER, completion: { percent: 90, missing: ['locality'] } } });
      await page.goto('./worker/profile/edit');
      await page.getByRole('button', { name: copy.go }).click();
      await expect(page.locator('#profile-locality')).toBeFocused();
    });

    test('text typed just before leaving the screen is kept', async ({ page }) => {
      const saves: unknown[] = [];
      let locality: string | null = null;
      await startAs(page, lang, WORKER);
      await mockNetwork(page, {
        '/api/auth/me': WORKER,
        'GET /api/workers/profile': (_url: URL, route: Route) => json(route, 200, { success: true, data: { ...EMPTY_WORKER, locality } }),
        'PUT /api/workers/profile': (_url: URL, route: Route) => {
          const body = route.request().postDataJSON() as { locality?: string };
          saves.push(body);
          locality = body.locality ?? locality;
          return json(route, 200, { success: true, data: { message: 'Profile updated', completion: { percent: 25, missing: ['photo'] } } });
        },
        '/api/workers/applications': [],
      });
      await page.goto('./worker/profile/edit');

      await page.locator('#profile-locality').fill('Kothrud');
      await page.waitForTimeout(1500);
      expect(saves).toEqual([{ locality: 'Kothrud' }]);
      await page.getByRole('link', { name: new RegExp(lang === 'hi' ? 'आवेदन' : 'Applied') }).click();
      await page.goBack();
      await expect(page.locator('#profile-locality')).toHaveValue('Kothrud');
      expect(saves).toHaveLength(1);
    });

    test('an employer profile autosaves a valid GSTIN, refuses a bad one and warns about review', async ({ page }) => {
      const saves: unknown[] = [];
      await startAs(page, lang, EMPLOYER);
      await mockNetwork(page, {
        '/api/auth/me': EMPLOYER,
        'GET /api/employers/profile': EMPLOYER_PROFILE,
        'PUT /api/employers/profile': (_url: URL, route: Route) => {
          saves.push(route.request().postDataJSON());
          return json(route, 200, { success: true, data: { message: 'Profile updated', completion: { percent: 55, missing: ['address'] } } });
        },
      });
      await page.goto('./employer/profile/edit');
      await expect(page.getByText(new RegExp(copy.gstReview))).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/employer-${lang}-390.png`, fullPage: true });

      const gst = page.locator('#profile-gst_number');
      await gst.fill('29abc');
      await gst.blur();
      await expect(page.getByRole('alert').filter({ hasText: /GST/ })).toBeVisible();
      await page.waitForTimeout(600);
      expect(saves).toEqual([]);

      await gst.fill('29abcde1234f1z5');
      await gst.blur();
      await expect(toastWith(page)(copy.saved)).toBeVisible();
      expect(saves).toEqual([{ gst_number: '29ABCDE1234F1Z5' }]);
    });
  });
}

test.describe('voice intro', () => {
  const RECORDER_STUB = () => {
    class FakeRecorder {
      state = 'inactive';
      mimeType = 'audio/webm;codecs=opus';
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])], { type: this.mimeType }) });
        this.onstop?.();
      }
    }
    Object.assign(window, { MediaRecorder: FakeRecorder });
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => ({ getTracks: () => [] }) }, configurable: true });
  };

  test('asks for the microphone only on tap, then uploads the clip as multipart audio', async ({ page }) => {
    const uploads: { type: string | undefined; body: string }[] = [];
    await startAs(page, 'en', WORKER);
    await page.addInitScript(RECORDER_STUB);
    await page.addInitScript(() => {
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      (window as unknown as { micAsked: number }).micAsked = 0;
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        (window as unknown as { micAsked: number }).micAsked += 1;
        return original(constraints);
      };
    });
    await mockNetwork(page, {
      '/api/auth/me': WORKER,
      'GET /api/workers/profile': EMPTY_WORKER,
      'POST /api/workers/voice-intro': (_url: URL, route: Route) => {
        uploads.push({ type: route.request().headers()['content-type'], body: route.request().postData() ?? '' });
        return json(route, 200, { success: true, data: { url: 'https://cdn.test/v.webm' } });
      },
    });
    await page.goto('./worker/profile/edit');

    await expect(page.getByText('Say hello in your own voice')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { micAsked: number }).micAsked)).toBe(0);
    await page.getByRole('button', { name: 'Start recording' }).click();
    await page.getByRole('button', { name: 'Stop' }).click();

    await expect(toastWith(page)('Voice message saved')).toBeVisible();
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.type).toMatch(/^multipart\/form-data/);
    expect(uploads[0]?.body).toContain('name="audio"; filename="voice-intro.webm"');
  });

  test('is left out, with nothing broken, where the browser cannot record', async ({ page }) => {
    await startAs(page, 'en', WORKER);
    await page.addInitScript(() => Object.assign(window, { MediaRecorder: undefined }));
    await mockNetwork(page, { '/api/auth/me': WORKER, 'GET /api/workers/profile': EMPTY_WORKER });
    await page.goto('./worker/profile/edit');
    await expect(page.getByRole('button', { name: 'Do it now' })).toBeVisible();
    await expect(page.getByText('Say hello in your own voice')).toHaveCount(0);
  });
});
