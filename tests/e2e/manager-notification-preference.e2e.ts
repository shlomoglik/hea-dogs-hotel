import { expect, test } from '@playwright/test';
import type { NextApiRequest, NextApiResponse } from 'next';
import admin from '../../src/lib/firebase/admin';
import preference from '../../src/pages/api/admin/notifications/preference';
import { capture, labels, login, open, token } from './helpers';

const uid = 'demo-manager';
const route = '/api/admin/notifications/preference';
const db = admin.firestore();
const saved = db.collection('managerNotificationPreferences').doc(uid);

for (const lang of ['he', 'en'] as const) {
  test(
    'manager notification preference saves from settings · ' + lang,
    async ({ browser }) => {
      const previous = await saved.get();
      const t = labels(lang);
      const { page, context, failures } = await open(
        browser,
        lang,
        lang === 'he',
      );
      let finishLoading!: () => void;
      const pending = new Promise<void>((resolve) => {
        finishLoading = resolve;
      });
      try {
        await saved.delete();
        await page.route('**' + route, async (intercepted) => {
          if (intercepted.request().method() === 'GET') await pending;
          await intercepted.continue();
        });
        await login(page, lang, uid);
        await page.getByRole('link', { name: t('operations') }).click();
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('settings'), exact: true })
          .click();
        const panel = page.getByRole('heading', {
          name: t('managerNotificationSettings'),
        });
        await expect(panel).toBeVisible();
        const section = page.locator('section').filter({ has: panel });
        await expect(
          section.getByRole('status', { name: t('loading') }),
        ).toBeVisible();
        const loadingSize = await section.boundingBox();
        finishLoading();
        const toggle = page.getByRole('checkbox', {
          name: t('managerNotificationOptIn'),
        });
        await expect(toggle).toBeEnabled();
        await expect(toggle).not.toBeChecked();
        expect((await section.boundingBox())?.height).toBe(loadingSize?.height);
        expect((await saved.get()).exists).toBe(false);
        if (lang === 'he') await toggle.tap();
        else await toggle.press('Space');
        await expect(toggle).toBeChecked();
        expect((await saved.get()).data()).toEqual({ enabled: true });
        await page.reload();
        await expect(toggle).toBeChecked();
        await expect(toggle).toBeEnabled();
        await panel.scrollIntoViewIfNeeded();
        await capture(page, lang + '-manager-notification-preference', true);
        await toggle.click();
        await expect(toggle).not.toBeChecked();
        await page.reload();
        await expect(toggle).toBeEnabled();
        await expect(toggle).not.toBeChecked();
        expect((await saved.get()).data()).toEqual({ enabled: false });
        expect(failures).toEqual([]);
      } finally {
        finishLoading();
        await context.close();
        if (previous.exists) await saved.set(previous.data()!);
        else await saved.delete();
      }
    },
  );
}

test('preference is private to the current manager and revocation denies an existing token', async ({
  request,
}) => {
  const prior = await saved.get();
  const manager = await token(uid);
  const headers = { Authorization: 'Bearer ' + manager };
  try {
    for (const method of ['GET', 'PATCH']) {
      const data = method === 'PATCH' ? { enabled: true } : undefined;
      expect((await request.fetch(route, { method, data })).status()).toBe(401);
      for (const other of ['demo-desk', 'demo-preference-customer']) {
        const auth = { Authorization: 'Bearer ' + (await token(other)) };
        expect(
          (
            await request.fetch(route, { method, headers: auth, data })
          ).status(),
        ).toBe(403);
      }
    }
    const set = () =>
      request.patch(route, { headers, data: { enabled: true } });
    for (const response of await Promise.all([set(), set()])) {
      expect(response.ok()).toBe(true);
      expect(await response.json()).toEqual({ enabled: true });
    }
    expect((await saved.get()).data()).toEqual({ enabled: true });
    const other = {
      Authorization: 'Bearer ' + (await token('demo-publisher')),
    };
    const readOther = await request.get(route, { headers: other });
    expect(await readOther.json()).toEqual({ enabled: false });
    expect(
      (await request.get(route + '?uid=demo-publisher', { headers })).status(),
    ).toBe(400);
    const originalAllowlist = process.env.ADMIN_UIDS;
    try {
      // This worker runs the same Next route handler with the current manager
      // removed from its synthetic allowlist. Reuse the existing Auth token.
      process.env.ADMIN_UIDS = 'demo-publisher';
      for (const method of ['GET', 'PATCH']) {
        let status = 0;
        const response = {
          setHeader() {},
          status(value: number) {
            status = value;
            return this;
          },
          json() {},
        };
        await preference(
          {
            method,
            headers: { authorization: headers.Authorization },
            query: {},
            body: { enabled: false },
          } as NextApiRequest,
          response as unknown as NextApiResponse,
        );
        expect(status).toBe(403);
      }
    } finally {
      if (originalAllowlist === undefined) delete process.env.ADMIN_UIDS;
      else process.env.ADMIN_UIDS = originalAllowlist;
    }
    expect((await saved.get()).data()).toEqual({ enabled: true });
  } finally {
    if (prior.exists) await saved.set(prior.data()!);
    else await saved.delete();
  }
});
