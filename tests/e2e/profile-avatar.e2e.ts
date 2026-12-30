import { readPrivateImage } from '../../src/lib/api/privateImageStorage';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import admin from '../../src/lib/firebase/admin';
import { capture, labels, login, open, token } from './helpers';

async function photo(background: string) {
  return {
    name: 'synthetic.jpg',
    mimeType: 'image/jpeg',
    buffer: await sharp({
      create: { width: 80, height: 64, channels: 3, background },
    })
      .withExif({ IFD0: { Artist: 'Synthetic author' } })
      .jpeg()
      .toBuffer(),
  };
}

for (const [lang, mobile] of [
  ['he', true],
  ['en', false],
] as const) {
  test(
    'owner adds, reopens, replaces and removes their profile avatar · ' + lang,
    async ({ browser, request }) => {
      const uid = 'demo-profile-avatar-' + lang;
      const t = labels(lang);
      const endpoint = '/api/user/avatar';
      const original = await photo('#207550');
      const replacement = await photo('#257bd1');
      const { page, context, failures } = await open(browser, lang, mobile);
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        if (!mobile) await page.setViewportSize({ width: 1280, height: 800 });
        const signInSubmit = page.locator('form > :last-child');
        await expect(signInSubmit).toHaveRole('button');
        await expect(signInSubmit).toHaveAccessibleName(t('signin'));
        await login(page, lang, uid);
        await page.route(
          '**' + endpoint,
          async (route) => {
            await held;
            await route.continue();
          },
          { times: 1 },
        );
        await page
          .getByRole('link', { name: t('profile'), exact: true })
          .click();
        const panel = page.locator('section.panel').filter({
          has: page.getByRole('heading', {
            name: t('avatarTitle'),
            exact: true,
          }),
        });
        const frame = panel.locator('[class*="_frame__"]');
        await expect(frame.locator('.MuiSkeleton-root')).toBeVisible();
        const size = await frame.boundingBox();
        expect(size?.width).toBe(88);
        expect(size?.height).toBe(88);
        release();
        const empty = panel.getByRole('img', { name: t('avatarEmpty') });
        await expect(empty).toBeVisible();
        const contactForm = page.locator('main form:last-child');
        await expect(
          contactForm.locator(':scope > :last-child').getByRole('button', {
            name: t('save'),
            exact: true,
          }),
        ).toBeVisible();
        const methods = page.getByRole('heading', { name: t('signInMethods') });
        await expect(methods).toBeVisible();
        const methodsPosition = await methods.boundingBox();
        const contactPosition = await contactForm.boundingBox();
        expect(methodsPosition!.y).toBeLessThan(contactPosition!.y);
        if (mobile)
          await contactForm
            .getByRole('button', { name: t('save'), exact: true })
            .scrollIntoViewIfNeeded();
        await capture(page, lang + '-profile-actions');
        expect((await frame.boundingBox())?.height).toBe(size?.height);
        const upload = async (
          key: 'avatarAdd' | 'avatarReplace',
          image: typeof original,
        ) => {
          const file = page.waitForEvent('filechooser');
          const button = panel.getByRole('button', { name: t(key) });
          if (mobile) await button.tap();
          else await button.press('Enter');
          await (await file).setFiles(image);
        };
        const avatar = panel.getByRole('img', {
          name: t('avatarTitle'),
          exact: true,
        });
        async function source() {
          await expect(avatar).toHaveAttribute(
            'src',
            /^blob:http:\/\/127\.0\.0\.1:3300\//,
          );
          await expect
            .poll(() =>
              avatar.evaluate((img: HTMLImageElement) => img.naturalWidth),
            )
            .toBe(80);
          return (await avatar.getAttribute('src'))!;
        }

        await upload('avatarAdd', {
          ...original,
          buffer: Buffer.from('bad image bytes'),
        });
        await expect(panel.getByRole('alert')).toHaveText(t('avatarInvalid'));
        await expect(empty).toBeVisible();
        await upload('avatarAdd', original);
        const first = await source();
        await page.reload();
        const reopened = await source();
        expect(reopened).not.toBe(first);
        await upload('avatarReplace', replacement);
        await expect(avatar).not.toHaveAttribute('src', reopened);
        await source();
        expect(
          await page.evaluate(async (url) => {
            try {
              await fetch(url);
              return false;
            } catch {
              return true;
            }
          }, reopened),
        ).toBe(true);

        const owner = { Authorization: 'Bearer ' + (await token(uid)) };
        const authorized = await request.get(endpoint, { headers: owner });
        expect(authorized.headers()['cache-control']).toBe('private, no-store');
        const { image } = await authorized.json();
        expect(image.mime).toBe('image/webp');
        const derivative = sharp(Buffer.from(image.base64, 'base64'));
        expect((await derivative.metadata()).exif).toBeUndefined();
        const [red, green, blue] = (await derivative.stats()).channels;
        expect(blue.mean).toBeGreaterThan(Math.max(red.mean, green.mean));
        const privateImages = admin
          .firestore()
          .collection('workspace')
          .doc(uid)
          .collection('privateImages');
        expect((await privateImages.get()).docs.map((row) => row.id)).toEqual([
          'avatar',
        ]);
        expect(
          await (
            await request.get(endpoint, {
              headers: {
                Authorization: 'Bearer ' + (await token('demo-manager')),
              },
            })
          ).json(),
        ).toEqual({ image: null });
        const persisted = (await privateImages.doc('avatar').get()).data();
        expect(persisted).toEqual({
          id: expect.any(String),
          size: expect.any(Number),
          width: expect.any(Number),
          height: expect.any(Number),
        });
        expect(
          (
            await readPrivateImage(uid, { kind: 'avatar' }, persisted!.id)
          ).toString('base64'),
        ).toBe(image.base64);
        await capture(page, lang + '-private-profile-avatar', true);

        await panel.getByRole('button', { name: t('avatarRemove') }).click();
        const dialog = page.getByRole('dialog', { name: t('avatarRemove') });
        await dialog.getByRole('button', { name: t('cancel') }).click();
        await expect(avatar).toBeVisible();
        await panel.getByRole('button', { name: t('avatarRemove') }).click();
        await dialog.getByRole('button', { name: t('confirmAction') }).click();
        await expect(empty).toBeVisible();
        expect((await privateImages.get()).empty).toBe(true);
        await expect(
          readPrivateImage(uid, { kind: 'avatar' }, persisted!.id),
        ).rejects.toMatchObject({ code: 404 });
        await page.reload();
        await expect(empty).toBeVisible();
        expect(failures).toEqual([]);
      } finally {
        release();
        await context.close();
      }
    },
  );
}

test('avatar routes accept only the authenticated account and reject unsupported uploads', async ({
  request,
}) => {
  const uid = 'demo-avatar-api';
  const headers = { Authorization: 'Bearer ' + (await token(uid)) };
  const outsider = {
    Authorization: 'Bearer ' + (await token('demo-avatar-stranger')),
  };
  const base = '/api/user/avatar';
  const send = (data: unknown) =>
    request.post(base + '/update', { headers, data });
  const original = await photo('#126a4d');
  const image = {
    mime: original.mimeType,
    base64: original.buffer.toString('base64'),
  };

  expect((await request.get(base)).status()).toBe(401);
  expect(
    (
      await request.post(base + '/update', { data: { action: 'remove' } })
    ).status(),
  ).toBe(401);
  expect(
    (
      await send({ action: 'replace', image: { ...image, mime: 'image/png' } })
    ).status(),
  ).toBe(400);
  expect(
    (
      await send({
        action: 'replace',
        image: {
          ...image,
          base64: Buffer.alloc(512 * 1024 + 1).toString('base64'),
        },
      })
    ).status(),
  ).toBe(400);
  expect((await send({ action: 'replace', image })).ok()).toBe(true);
  expect(await (await request.get(base, { headers: outsider })).json()).toEqual(
    { image: null },
  );
  expect(
    (
      await request.get(base + '?ownerId=' + uid, { headers: outsider })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post(base + '/update', {
        headers: outsider,
        data: { action: 'remove', ownerId: uid },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post(base + '/update?ownerId=' + uid, {
        headers: outsider,
        data: { action: 'remove' },
      })
    ).status(),
  ).toBe(400);
  const raw =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/workspace/' +
    uid +
    '/privateImages/avatar';
  expect((await request.get(raw, { headers: outsider })).status()).toBe(403);
  expect((await request.get(raw, { headers })).status()).toBe(403);
  expect((await (await request.get(base, { headers })).json()).image.mime).toBe(
    'image/webp',
  );
  expect((await send({ action: 'remove' })).ok()).toBe(true);
});
