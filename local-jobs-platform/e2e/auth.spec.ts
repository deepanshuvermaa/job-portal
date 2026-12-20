import { expect, test, type Page } from '@playwright/test';

/**
 * Real phone-OTP flows (plan §4). Two modes:
 *  - Firebase test numbers: E2E_FIREBASE_TEST_PHONE (an existing worker account),
 *    E2E_NEW_WORKER_PHONE / E2E_NEW_EMPLOYER_PHONE (unregistered), E2E_FIREBASE_TEST_CODE.
 *  - Emulator: E2E_FIREBASE_EMULATOR=1, VITE_FIREBASE_AUTH_EMULATOR_HOST (e.g. 127.0.0.1:9099),
 *    E2E_FIREBASE_PROJECT (default demo-localjobs). Fresh numbers are generated per run.
 * The backend under test must accept the same Firebase project.
 */
const EMULATOR = process.env.E2E_FIREBASE_EMULATOR === '1';
const EMULATOR_HOST = process.env.VITE_FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';
const PROJECT = process.env.E2E_FIREBASE_PROJECT ?? 'demo-localjobs';
const TEST_CODE = process.env.E2E_FIREBASE_TEST_CODE ?? '123456';

test.skip(!EMULATOR && !process.env.E2E_FIREBASE_TEST_PHONE, 'Set E2E_FIREBASE_TEST_PHONE or E2E_FIREBASE_EMULATOR=1');
test.describe.configure({ mode: 'serial' });

const freshNumber = () => `9${String(Date.now()).slice(-6)}${Math.floor(100 + Math.random() * 900)}`;

const numbers = {
  newWorker: EMULATOR ? freshNumber() : process.env.E2E_NEW_WORKER_PHONE,
  newEmployer: EMULATOR ? freshNumber() : process.env.E2E_NEW_EMPLOYER_PHONE,
  // In emulator mode the returning user is the worker created by the first test.
  returning: process.env.E2E_FIREBASE_TEST_PHONE,
};

async function codeFor(phone10: string): Promise<string> {
  if (!EMULATOR) return TEST_CODE;
  const res = await fetch(`http://${EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/verificationCodes`);
  const body = (await res.json()) as { verificationCodes?: { phoneNumber: string; code: string }[] };
  const mine = (body.verificationCodes ?? []).filter((c) => c.phoneNumber === `+91${phone10}`);
  const latest = mine[mine.length - 1];
  if (!latest) throw new Error(`No emulator code for +91${phone10}`);
  return latest.code;
}

async function start(page: Page, query = '') {
  await page.addInitScript(() => {
    window.localStorage.setItem('app-storage', JSON.stringify({ state: { language: 'en' }, version: 0 }));
  });
  await page.goto(`auth/phone${query}`);
}

async function requestCode(page: Page, phone10: string) {
  await page.getByLabel('Mobile number').fill(phone10);
  await page.getByRole('button', { name: 'Get OTP' }).click();
  await expect(page.getByLabel('6-digit OTP')).toBeFocused();
}

async function enterCode(page: Page, phone10: string, code?: string) {
  await page.getByLabel('6-digit OTP').fill(code ?? (await codeFor(phone10)));
}

async function fillQuickProfile(page: Page, nameLabel: string, name: string, cityLabel: string) {
  await page.getByLabel(nameLabel).fill(name);
  await page.getByLabel(cityLabel).fill('Indore');
  await page.keyboard.press('Escape');
}

test('new worker: phone → OTP → quick profile → dashboard (role step skipped by intent)', async ({ page }) => {
  test.skip(!numbers.newWorker, 'Set E2E_NEW_WORKER_PHONE');
  const phone = numbers.newWorker!;
  await start(page, '?intent=worker');
  await requestCode(page, phone);
  await enterCode(page, phone);
  await expect(page).toHaveURL(/\/worker\/signup$/);
  await fillQuickProfile(page, 'Your name', 'E2E Worker', 'Your city');
  await page.getByRole('button', { name: 'Driver' }).click();
  await page.getByRole('button', { name: 'Start finding jobs' }).click();
  await expect(page).toHaveURL(/\/worker\/dashboard$/);
  if (EMULATOR) numbers.returning = phone;
});

test('new employer: phone → OTP → role → quick profile → dashboard', async ({ page }) => {
  test.skip(!numbers.newEmployer, 'Set E2E_NEW_EMPLOYER_PHONE');
  const phone = numbers.newEmployer!;
  await start(page);
  await requestCode(page, phone);
  await enterCode(page, phone);
  await expect(page).toHaveURL(/\/auth\/role-select$/);
  await page.getByRole('button', { name: /I want to hire/ }).click();
  await fillQuickProfile(page, 'Shop or company name', 'E2E Traders', 'City');
  await page.getByRole('button', { name: 'Start hiring' }).click();
  await expect(page).toHaveURL(/\/employer\/dashboard$/);
});

test('returning user lands on ?next', async ({ page }) => {
  test.skip(!numbers.returning, 'No returning account: set E2E_FIREBASE_TEST_PHONE or run the new-worker test first');
  const phone = numbers.returning!;
  await start(page, `?next=${encodeURIComponent('/worker/jobs')}`);
  await requestCode(page, phone);
  await enterCode(page, phone);
  await expect(page).toHaveURL(/\/worker\/jobs$/);
});

test('wrong code shows the friendly error and keeps the user on the OTP step', async ({ page }) => {
  const phone = numbers.returning ?? numbers.newWorker ?? freshNumber();
  await start(page);
  await requestCode(page, phone);
  const real = await codeFor(phone);
  await enterCode(page, phone, real === '000000' ? '111111' : '000000');
  await expect(page.getByRole('alert')).toHaveText('Wrong code. Check the SMS and try again');
  await expect(page.getByLabel('6-digit OTP')).toHaveValue('');
});

test.fixme('expired code shows "Code expired. Tap Resend"', async () => {
  // Neither Firebase test numbers nor the emulator can expire a code on demand;
  // the mapping is covered by unit tests (errors.test.ts).
});
