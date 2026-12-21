import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { catalog, type IKey } from '../../src/lib/boarding/catalog';
import { apiKey, baseURL, optedIn } from './fixture';

test('The Staging server initializes without a key and rejects a malformed token locally', async ({
  request,
}) => {
  // Verify that the built server and runtime agree before token validation.
  // An undecodable token fails before any signature lookup or database read.
  const response = await request.get('/api/user', {
    headers: { Authorization: 'Bearer synthetic-invalid' },
  });
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({ error: 'unauthorized' });
});

for (const lang of ['he', 'en'] as const) {
  test(
    'Staging build uses Email/Password at the root entirely offline · ' + lang,
    async ({ browser }) => {
      const t = (key: IKey) => catalog[key][lang];
      const context = await browser.newContext({
        locale: lang === 'he' ? 'he-IL' : 'en-GB',
        serviceWorkers: 'block',
        viewport:
          lang === 'he'
            ? { width: 390, height: 844 }
            : { width: 1360, height: 920 },
      });
      let intercepted = 0;
      await context.route('**/*', (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === baseURL) return route.continue();
        if (
          url.origin === 'https://identitytoolkit.googleapis.com' &&
          url.pathname === '/v1/accounts:signInWithPassword' &&
          request.method() === 'POST' &&
          url.searchParams.get('key') === apiKey
        ) {
          intercepted++;
          return route.fulfill({
            status: 400,
            json: {
              error: { code: 400, message: 'INVALID_LOGIN_CREDENTIALS' },
            },
          });
        }
        return route.abort();
      });
      const page = await context.newPage();
      await page.goto(baseURL + '/');
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        lang === 'he' ? 'rtl' : 'ltr',
      );
      await expect(
        page.getByRole('heading', { name: t('welcome') }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: t('continueGoogle') }),
      ).toHaveCount(optedIn ? 1 : 0);
      await expect(
        page.getByRole('button', { name: t('useEmailLink') }),
      ).toHaveCount(optedIn ? 1 : 0);
      if (optedIn) {
        await page.getByRole('button', { name: t('continueGoogle') }).click();
        await expect(page.getByText(t('providerRecovery'))).toBeVisible();
      }
      await page.getByLabel(t('email')).fill('synthetic@example.test');
      await page.getByLabel(t('password')).fill(randomUUID());
      await page
        .getByRole('button', { name: t('signin'), exact: true })
        .click();
      await expect(page.getByText(t('signInError'))).toBeVisible();
      expect(intercepted).toBe(1);
      await context.close();
    },
  );
}
