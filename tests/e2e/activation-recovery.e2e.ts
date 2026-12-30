import { expect, test } from '@playwright/test';
import type { NextApiRequest, NextApiResponse } from 'next';
import type { Transaction } from 'firebase-admin/firestore';
import { labels, open, login } from './helpers';
import admin from '../../src/lib/firebase/admin';
import change from '../../src/pages/api/admin/agreements/change';
import { assertIsolated } from '../isolated';

test('SDK denial after staging activation writes rolls back and requires renewed review', async ({
  browser,
}) => {
  assertIsolated();
  const db = admin.firestore();
  const config = db.doc('settings/agreements');
  expect((await config.get()).exists).toBe(false);
  const { page, context } = await open(browser, 'en', false);
  const t = labels('en');
  await login(page, 'en', 'demo-manager');
  await page.goto('/app/admin/settings/terms');
  const button = (key: Parameters<typeof t>[0]) =>
    page.getByRole('button', { name: t(key), exact: true });
  const text = 'Synthetic recovery fixture';
  try {
    await page.getByLabel(t('version')).fill('retry-1');
    await page.getByLabel(t('termsText')).fill(text);
    await button('saveDraft').click();
    await expect(button('reviewTerms')).toBeVisible();
    await page.getByLabel(t('termsText')).fill(text + ' changed');
    await button('saveDraft').click();
    await expect(page.getByText(t('versionInUse'))).toBeVisible();
    await expect(page.getByLabel(t('termsText'))).toHaveValue(
      text + ' changed',
    );
    await button('suggestVersion').click();
    await expect(page.getByLabel(t('version'))).not.toHaveValue('retry-1');
    await page.reload();
    await button('reviewTerms').click();
    const logs: unknown[][] = [];
    let status = 0,
      correlation = '',
      body: unknown;
    // Only the Playwright worker SDK is faulted. Exercise the real handler and
    // real emulator transaction, aborting after all writes and before commit.
    await page.route(
      '**/api/admin/agreements/change',
      async (route) => {
        const run = db.runTransaction;
        const log = console.error;
        try {
          db.runTransaction = async function <T>(
            fn: (tx: Transaction) => Promise<T>,
          ): Promise<T> {
            return run.call(db, async (tx) => {
              await fn(tx);
              throw Object.assign(new Error(text), { code: 7 });
            }) as Promise<T>;
          };
          console.error = (...args: unknown[]) => logs.push(args);
          await change(
            {
              method: 'POST',
              url: '/api/admin/agreements/change',
              headers: route.request().headers(),
              body: route.request().postDataJSON(),
            } as NextApiRequest,
            {
              setHeader(key: string, value: string) {
                if (key === 'X-Request-ID') correlation = value;
              },
              status(n: number) {
                status = n;
                return this;
              },
              json(data: unknown) {
                body = data;
              },
            } as NextApiResponse,
          );
        } finally {
          db.runTransaction = run;
          console.error = log;
        }
        await route.fulfill({ status, json: body });
      },
      { times: 1 },
    );
    await button('activateTerms').click();
    await expect(page.getByText(t('reviewAgain'))).toBeVisible();
    expect(status).toBe(503);
    expect(body).toEqual({ error: 'unavailable' });
    expect(correlation).toMatch(/^[a-f0-9-]{36}$/);
    expect(logs).toEqual([
      ['API failure', { operation: 'agreement-change', code: 7, correlation }],
    ]);
    expect((await config.get()).exists).toBe(false);
    expect((await config.collection('en').get()).empty).toBe(true);
    expect((await config.collection('audit').get()).size).toBe(1);
    expect(
      (await config.collection('drafts').doc('en').get()).get('text'),
    ).toBe(text);
    await expect(button('activateTerms')).toBeDisabled();
    const refreshed = page.waitForResponse((r) =>
      r.url().endsWith('/api/admin/agreements/editor'),
    );
    await page
      .getByRole('dialog')
      .getByRole('button', { name: t('refresh') })
      .click();
    await refreshed;
    await button('reviewTerms').click();
    await expect(page.locator('.agreementText')).toHaveText(text);
    await button('activateTerms').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await config.get()).get('required')).toBe(false);
    expect((await config.collection('audit').get()).size).toBe(2);
  } finally {
    await context.close();
    await db.recursiveDelete(config);
  }
});
