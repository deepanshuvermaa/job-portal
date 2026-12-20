import { expect, test, type Page } from '@playwright/test';
import { openAs } from './a11y.fixtures';

/** Records every text node that looks like a translation key ("jobCard.apply") while the page loads. */
async function watchForRawKeys(page: Page) {
  await page.addInitScript(() => {
    const seen = new Set<string>();
    (window as unknown as { rawKeys: Set<string> }).rawKeys = seen;
    const scan = (root: Node) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = (n.textContent ?? '').trim();
        if (/^[a-z][A-Za-z]+(\.[A-Za-z]+)+$/.test(text)) seen.add(text);
      }
    };
    new MutationObserver(() => scan(document)).observe(document, { subtree: true, childList: true, characterData: true });
  });
}

const dictionaryRequests = (page: Page) => {
  const requested: string[] = [];
  page.on('request', (r) => {
    const match = /\/assets\/(en|hi)-[\w-]+\.js$/.exec(r.url());
    if (match) requested.push(match[1]);
  });
  return requested;
};

test('loads only the saved language, never paints raw keys, and fetches the other language on switch', async ({ page }) => {
  await watchForRawKeys(page);
  const requested = dictionaryRequests(page);
  // A slow network: the dictionary arrives late, and the page must wait for it instead of showing keys.
  await page.route(/\/assets\/hi-[\w-]+\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });

  await openAs(page, null, 'hi', './auth/phone');
  await expect(page.getByRole('group', { name: 'भाषा' })).toBeVisible();
  expect(requested).toEqual(['hi']);

  await page.getByRole('button', { name: 'EN' }).click();
  await expect(page.getByRole('group', { name: 'Language' })).toBeVisible();
  expect(requested).toEqual(['hi', 'en']);
  expect(await page.evaluate(() => [...(window as unknown as { rawKeys: Set<string> }).rawKeys])).toEqual([]);
});

test('a route that reads strings waits for the dictionary instead of flashing keys', async ({ page }) => {
  await watchForRawKeys(page);
  await page.route(/\/assets\/en-[\w-]+\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await openAs(page, null, 'en', './terms');
  await expect(page.getByRole('heading', { name: 'Terms of use' })).toBeVisible();
  expect(await page.evaluate(() => [...(window as unknown as { rawKeys: Set<string> }).rawKeys])).toEqual([]);
});
