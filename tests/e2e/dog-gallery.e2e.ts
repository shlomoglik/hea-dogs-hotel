import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { capture, labels, login, open, token } from './helpers';

async function image(color: string) {
  return {
    name: 'synthetic.png',
    mimeType: 'image/png',
    buffer: await sharp({
      create: { width: 240, height: 180, channels: 3, background: color },
    })
      .png()
      .toBuffer(),
  };
}

for (const [lang, mobile] of [
  ['he', true],
  ['en', false],
] as const) {
  test(
    'owner changes and reopens private dog photos · ' + lang,
    async ({ request, browser }) => {
      const uid = 'demo-dog-gallery-' + lang;
      const t = labels(lang);
      const auth = await token(uid);
      const response = await request.post('/api/dogs/create', {
        headers: { Authorization: 'Bearer ' + auth },
        data: [
          {
            dogName: 'Demo Gallery',
            dogAge: '4',
            dogGender: 'Male',
            dogBread: 'Mixed',
          },
        ],
      });
      expect(response.ok()).toBe(true);
      const {
        ids: [dogId],
      } = await response.json();
      const dogURL = '/app/dogs/' + dogId;
      const apiURL = '/api/dogs/' + dogId + '/photos';
      const { page, context, failures } = await open(browser, lang, mobile);
      const [green, orange, blue] = await Promise.all([
        image('#206c54'),
        image('#df8535'),
        image('#267fd5'),
      ]);
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        if (!mobile) await page.setViewportSize({ width: 1280, height: 800 });
        await login(page, lang, uid);
        await page.route(
          '**' + apiURL,
          async (route) => {
            await held;
            await route.continue();
          },
          { times: 1 },
        );
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('dogs'), exact: true })
          .click();
        await page.getByRole('link', { name: /Demo Gallery/ }).click();
        await expect(page).toHaveURL(dogURL);
        const gallery = page.locator('section.panel').filter({
          has: page.getByRole('heading', { name: t('dogPhotos'), exact: true }),
        });
        const loading = gallery.locator('[aria-busy=true]');
        await expect(loading.locator('.MuiSkeleton-root')).toBeVisible();
        const frame = gallery.locator('[class*="_cover__"]');
        const size = await frame.boundingBox();
        expect(size?.height).toBeGreaterThan(180);
        release();
        const placeholder = gallery.getByText(t('dogPhotoEmpty'));
        await expect(placeholder).toBeVisible();
        const settled = await frame.boundingBox();
        expect(settled?.height).toBe(size?.height);
        const setFile = async (
          key: 'dogPhotoAdd' | 'dogPhotoReplace',
          data: typeof green,
        ) => {
          const picker = page.waitForEvent('filechooser');
          const control = gallery.getByRole('button', {
            name: t(key),
            exact: true,
          });
          if (mobile) await control.tap();
          else await control.press('Enter');
          await (await picker).setFiles(data);
        };
        const cover = gallery.getByRole('img', {
          name: t('dogPhotoCover'),
          exact: true,
        });
        const photo = gallery.getByRole('img', {
          name: t('dogPhotoAttachment'),
          exact: true,
        });
        const blob = async () => {
          await expect(cover).toHaveAttribute(
            'src',
            /^blob:http:\/\/127\.0\.0\.1:3300\//,
          );
          await expect
            .poll(() =>
              cover.evaluate(
                (element: HTMLImageElement) => element.naturalWidth,
              ),
            )
            .toBe(240);
          return (await cover.getAttribute('src'))!;
        };

        await setFile('dogPhotoAdd', {
          ...green,
          buffer: Buffer.from('bad synthetic file'),
        });
        await expect(gallery.getByRole('alert')).toContainText(
          t('dogPhotoInvalid'),
        );
        await expect(placeholder).toBeVisible();
        await setFile('dogPhotoAdd', green);
        const original = await blob();
        await setFile('dogPhotoAdd', orange);
        await expect(photo).toHaveAttribute('src', /^blob:/);
        await expect(cover).toHaveAttribute('src', original);
        await page.reload();
        const reopened = await blob();
        expect(reopened).not.toBe(original);
        await expect(photo).toBeVisible();

        await gallery
          .getByRole('button', { name: t('dogPhotoMakeCover'), exact: true })
          .click();
        await expect(cover).not.toHaveAttribute('src', reopened);
        const swapped = await blob();
        const originalReleased = await page.evaluate(async (url) => {
          try {
            await fetch(url);
            return false;
          } catch {
            return true;
          }
        }, reopened);
        expect(originalReleased).toBe(true);
        await setFile('dogPhotoReplace', blue);
        await expect(cover).not.toHaveAttribute('src', swapped);
        await blob();
        await expect(photo).toHaveCount(1);
        expect(
          await cover.evaluate((element: HTMLImageElement) => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(element, 0, 0, 1, 1);
            const [red, green, blue] = ctx.getImageData(0, 0, 1, 1).data;
            return blue > red && blue > green;
          }),
        ).toBe(true);
        await capture(page, lang + '-private-dog-gallery', true);

        const removeCover = gallery.getByRole('button', {
          name: t('dogPhotoRemoveCover'),
          exact: true,
        });
        const confirm = page.getByRole('dialog', {
          name: t('dogPhotoRemove'),
          exact: true,
        });
        const confirmRemove = confirm.getByRole('button', {
          name: t('confirmAction'),
        });
        await removeCover.click();
        await confirm.getByRole('button', { name: t('cancel') }).click();
        await expect(cover).toBeVisible();
        await removeCover.click();
        await confirmRemove.click();
        await blob();
        await expect(photo).toHaveCount(0);
        await removeCover.click();
        await confirmRemove.click();
        await expect(placeholder).toBeVisible();
        expect(failures).toEqual([]);

        const outsider = await open(browser, lang, mobile);
        try {
          await login(outsider.page, lang, 'demo-gallery-other-' + lang);
          let calls = 0;
          outsider.page.on('request', (entry) => {
            if (new URL(entry.url()).pathname === apiURL) calls++;
          });
          await outsider.page.goto(dogURL);
          await expect(
            outsider.page.getByText(t('notFound'), { exact: true }),
          ).toBeVisible();
          await expect(
            outsider.page.getByRole('heading', { name: t('dogPhotos') }),
          ).toHaveCount(0);
          expect(calls).toBe(0);
        } finally {
          await outsider.context.close();
        }
      } finally {
        release();
        await context.close();
      }
    },
  );
}
