import { test, expect } from '@playwright/test';
import { labels, login, open, token } from './helpers';

test('booking history loading, error and empty states stay in the history panel', async ({
  browser,
  request,
}) => {
  const { context, page } = await open(browser, 'en', false);
  const t = labels('en');
  const uid = 'demo-dog-history';
  const name = 'Synthetic Juniper';
  await login(page, 'en', uid);
  const response = await request.post('/api/dogs/create', {
    headers: { Authorization: 'Bearer ' + (await token(uid)) },
    data: [
      { dogName: name, dogBread: 'Mixed', dogAge: '4', dogGender: 'Male' },
    ],
  });
  expect(response.ok()).toBe(true);
  await page
    .getByRole('navigation')
    .getByRole('link', { name: t('dogs') })
    .click();

  let releaseRequest!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseRequest = resolve;
  });
  await page.route(
    '**/api/invitation',
    async (route) => {
      await gate;
      await route.abort();
    },
    { times: 1 },
  );

  await page.locator('.dogCard').filter({ hasText: name }).click();
  const history = page.getByRole('tabpanel', { name: t('dogHistory') });
  try {
    await page.getByRole('tab', { name: t('dogHistory') }).click();
    await expect(history.getByRole('status')).toContainText(t('loading'));
  } finally {
    releaseRequest();
  }
  await expect(history.getByRole('alert')).toContainText(t('unavailable'));
  await history.getByRole('button', { name: t('retry') }).click();
  await expect(history.getByText(t('noStays'))).toBeVisible();
  await expect(history.locator('form')).toHaveCount(0);
  await page.getByRole('tab', { name: t('dogDetails') }).click();
  await expect(page.getByLabel(t('dogName'))).toHaveValue(name);
  await context.close();
});
