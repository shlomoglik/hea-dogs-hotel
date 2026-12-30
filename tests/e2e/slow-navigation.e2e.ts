import { expect, test } from '@playwright/test';
import admin from '../../src/lib/firebase/admin';
import { readFileSync } from 'node:fs';
import { login, open, labels, token } from './helpers';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';

// Hold only the next screen's script. The UI, Auth and Firestore calls remain real.
const { pages } = JSON.parse(
  readFileSync('.next/build-manifest.json', 'utf8'),
) as { pages: Record<string, string[]> };
const screen = '/app/admin/invitations';
const scripts = pages[screen].filter(
  (chunk) => !pages['/app/admin'].includes(chunk) && chunk.endsWith('.js'),
);

for (const lang of ['he', 'en'] as const) {
  test(
    'a slow mobile navigation never opens a decision on the outgoing dashboard · ' +
      lang,
    async ({ browser, request }) => {
      const t = labels(lang);
      const owner = await token('demo-slow-' + lang);
      const headers = { Authorization: 'Bearer ' + owner };
      const post = async (path: string, data: unknown) =>
        (await request.post('/api/' + path, { data, headers })).json();
      const name = 'Demo Gate ' + lang;
      const db = admin.firestore();
      // A full first page of earlier approved stays reproduces a busy queue.
      const earlier = db.collection(
        'workspace/demo-earlier-' + lang + '/invitations',
      );
      const batch = db.batch();
      const since = moveDay(hotelDay(), -5);
      for (let index = 0; index < 20; index++) {
        batch.create(earlier.doc(String(index)), {
          status: 'confirmed',
          revision: 2,
          startDate: since,
          endDate: moveDay(since, 1),
          dogs: [],
          history: [],
        });
      }
      const { ids } = await post('dogs/create', [
        {
          dogName: name,
          dogGender: 'Female',
          dogAge: '5',
          dogBread: 'Mixed',
          care: 'Synthetic walk',
        },
      ]);
      const { id } = await post('invitation/create', {
        dogIds: ids,
        ownerName: 'Test',
        phone: '0500000000',
        status: 'send_for_confirmation',
        startDate: hotelDay(),
        endDate: moveDay(hotelDay(), 1),
      });
      expect(id).toBeTruthy();
      const { context, page, failures } = await open(browser, lang, true);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const held = (url: URL) =>
        url.origin === 'http://127.0.0.1:3300' &&
        scripts.some((chunk) => url.pathname.endsWith(chunk));
      const requested = page.waitForRequest((r) => held(new URL(r.url())));
      await page.route(held, async (route) => {
        await gate;
        await route.continue();
      });
      try {
        await batch.commit();
        await login(page, lang, 'demo-desk');
        await page.getByRole('link', { name: t('operations') }).click();
        await expect(
          page.getByRole('heading', { name: t('dashboard'), exact: true }),
        ).toBeVisible();
        const row = page
          .locator('article.staffBooking')
          .filter({ hasText: name });
        const approve = row.getByRole('button', {
          name: t('approve'),
          exact: true,
        });
        await approve.evaluate((element) =>
          element.scrollIntoView({ block: 'center' }),
        );
        const rect = await approve.boundingBox();
        expect(rect).not.toBeNull();
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('requests'), exact: true })
          .click();
        await requested;
        await expect(page.locator('main')).toHaveAttribute('inert', '');
        await expect(page.getByRole('status')).toHaveText(t('loading'));
        await page.touchscreen.tap(
          rect!.x + rect!.width / 2,
          rect!.y + rect!.height / 2,
        );
        const dialog = page.getByRole('dialog');
        await expect(dialog).toHaveCount(0);
        release();
        await expect(page).toHaveURL(screen);
        await expect(
          page.getByRole('heading', {
            name: t('requests'),
            level: 1,
            exact: true,
          }),
        ).toBeVisible();
        await expect(page.locator('main')).not.toHaveAttribute('inert', '');
        await expect(
          row.getByText(t('send_for_confirmation'), { exact: true }),
        ).toBeVisible();
        let releaseCare!: () => void;
        const profile = new Promise<void>((resolve) => {
          releaseCare = resolve;
        });
        await page.route(
          'http://127.0.0.1:3300/api/admin/users/detail?*',
          async (route) => {
            await profile;
            await route.continue();
          },
        );
        const confirm = dialog.getByRole('button', {
          name: t('confirmAction'),
        });
        try {
          await approve.click();
          await expect(dialog.getByText('Synthetic walk')).toBeVisible();
          await expect(dialog.getByRole('status')).toBeVisible();
          await expect(confirm).toBeDisabled();
        } finally {
          releaseCare();
        }
        await expect(dialog.getByRole('status')).toHaveCount(0);
        await expect(confirm).toBeEnabled();
        const approval = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              '/api/admin/invitations/status' &&
            response.request().method() === 'PATCH',
        );
        await confirm.click();
        expect(await (await approval).json()).toEqual({
          id,
          status: 'confirmed',
        });
        const records = await (
          await request.get('/api/invitation', { headers })
        ).json();
        expect(records).toMatchObject([
          { id, status: 'confirmed', revision: 2 },
        ]);
        // Approval changes the sorting group. Find the booking through search
        // even when it falls beyond the first page of the requests list.
        await page.getByRole('searchbox', { name: t('search') }).fill(name);
        await expect(
          row.getByText(t('confirmed'), { exact: true }),
        ).toBeVisible();
        expect(failures).toEqual([]);
      } finally {
        release();
        await context.close();
        const cleanup = db.batch();
        for (const booking of (await earlier.get()).docs)
          cleanup.delete(booking.ref);
        await cleanup.commit();
      }
    },
  );
}
