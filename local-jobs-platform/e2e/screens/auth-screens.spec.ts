import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS_DIR ?? path.resolve(process.cwd(), '../../_artifacts/s3-shots');

const VIEWPORTS = [
  { name: '390', width: 390, height: 844 },
  { name: '1440', width: 1440, height: 900 },
] as const;
const LANGS = ['en', 'hi'] as const;

const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

/** Only the app and Google Fonts may load; the API is fulfilled locally. */
async function isolate(page: Page, lang: (typeof LANGS)[number]) {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      return route.continue();
    }
    if (url.hostname !== 'api.mock.invalid') return route.abort();
    if (url.pathname === '/api/public/stats') return route.fulfill(json({ success: true, data: { jobs: 1240, workers: 8200, employers: 640 } }));
    if (url.pathname === '/api/firebase-auth/verify') return route.fulfill(json({ success: true, data: { isNewUser: true, phone: '9876543210' } }));
    if (url.pathname === '/public/cities') return route.fulfill(json([{ city: 'Indore', state: 'Madhya Pradesh' }]));
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"success":false,"code":"NOT_FOUND"}' });
  });
  await page.addInitScript((language) => {
    window.localStorage.setItem('app-storage', JSON.stringify({ state: { language }, version: 0 }));
  }, lang);
}

async function shot(page: Page, name: string, fullPage = false) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage, animations: 'disabled' });
}

async function toOtp(page: Page) {
  await page.getByRole('textbox', { name: /mobile number|मोबाइल नंबर/i }).fill('9876543210');
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('#auth-otp')).toBeVisible();
}

for (const vp of VIEWPORTS) {
  for (const lang of LANGS) {
    test(`auth screens ${vp.name} ${lang}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await isolate(page, lang);

      await page.goto('auth/phone');
      await expect(page.locator('#auth-phone')).toBeVisible();
      if (vp.name === '1440') await expect(page.getByTestId('brand-live-jobs')).toBeVisible();
      await shot(page, `phone-${vp.name}-${lang}`);

      await page.locator('#auth-phone').fill('9876543210');
      await shot(page, `phone-filled-${vp.name}-${lang}`);

      await toOtp(page);
      await page.locator('#auth-otp').fill('1234');
      await shot(page, `otp-${vp.name}-${lang}`);

      await page.goto('auth/phone?intent=worker');
      await toOtp(page);
      await page.locator('#auth-otp').fill('123456');
      await expect(page).toHaveURL(/\/worker\/signup$/);
      await expect(page.locator('#quick-name')).toBeVisible();
      await shot(page, `profile-worker-${vp.name}-${lang}`);
      if (vp.name === '390') await shot(page, `profile-worker-${vp.name}-${lang}-full`, true);
    });
  }
}

for (const lang of LANGS) {
  test(`extra states 390 ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await isolate(page, lang);

    await page.goto('auth/phone?reason=suspended');
    await expect(page.getByRole('alert')).toBeVisible();
    await shot(page, `state-suspended-390-${lang}`);

    await page.goto('auth/phone');
    await page.locator('#auth-phone').fill('5876');
    await page.locator('#auth-phone').blur();
    await expect(page.getByRole('alert')).toBeVisible();
    await shot(page, `state-invalid-phone-390-${lang}`);

    await page.goto('auth/phone');
    await toOtp(page);
    await page.locator('#auth-otp').fill('000000');
    await expect(page.getByRole('alert')).toBeVisible();
    await shot(page, `state-wrong-code-390-${lang}`);

    await page.goto('auth/phone');
    await toOtp(page);
    await page.locator('#auth-otp').fill('123456');
    await expect(page).toHaveURL(/\/auth\/role-select$/);
    await shot(page, `role-390-${lang}`);

    await page.goto('auth/phone?intent=employer');
    await toOtp(page);
    await page.locator('#auth-otp').fill('123456');
    await expect(page).toHaveURL(/\/employer\/signup$/);
    await shot(page, `profile-employer-390-${lang}-full`, true);

    await page.goto('admin/login');
    await expect(page.locator('#auth-phone')).toBeVisible();
    await shot(page, `admin-390-${lang}`);
  });
}
