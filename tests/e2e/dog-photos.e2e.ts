import { randomUUID } from 'node:crypto';
import { readPrivateImage } from '../../src/lib/api/privateImageStorage';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import admin from '../../src/lib/firebase/admin';
import { token } from './helpers';

test('private photos validate, replace and remove atomically for the dog owner', async ({
  request,
}) => {
  const uid = 'demo-photo-owner';
  const headers = { Authorization: 'Bearer ' + (await token(uid)) };
  const created = await request.post('/api/dogs/create', {
    headers,
    data: [
      {
        dogName: 'Demo photo dog',
        dogBread: 'Mixed',
        dogAge: '4',
        dogGender: 'Male',
      },
    ],
  });
  expect(created.ok()).toBe(true);
  const {
    ids: [dogId],
  } = await created.json();
  const url = '/api/dogs/' + dogId + '/photos';
  const read = (id?: string) =>
    request.get(url + (id ? '?id=' + id : ''), { headers });
  const change = (data: unknown, key = randomUUID()) =>
    request.post(url + '/update', {
      headers: { ...headers, 'Idempotency-Key': key },
      data,
    });
  const original = await sharp({
    create: { width: 32, height: 24, channels: 3, background: 'green' },
  })
    .withExif({ IFD0: { Artist: 'Synthetic metadata' } })
    .jpeg()
    .toBuffer();
  const image = { mime: 'image/jpeg', base64: original.toString('base64') };
  expect((await request.get(url)).status()).toBe(401);
  for (const actor of ['demo-other-photo', 'demo-desk', 'demo-manager']) {
    const outsider = { Authorization: 'Bearer ' + (await token(actor)) };
    expect((await request.get(url, { headers: outsider })).status()).toBe(404);
    expect(
      (
        await request.post(url + '/update', {
          headers: outsider,
          data: { action: 'add', primary: true, image },
        })
      ).status(),
    ).toBe(404);
  }
  expect(
    (
      await change({
        action: 'add',
        primary: true,
        image: { ...image, mime: 'image/png' },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await change({
        action: 'add',
        primary: true,
        image: { ...image, base64: 'AAAA' },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await change({
        action: 'add',
        primary: true,
        image: {
          ...image,
          base64: Buffer.alloc(512 * 1024 + 1).toString('base64'),
        },
      })
    ).status(),
  ).toBe(400);
  expect(await (await read()).json()).toEqual({ primary: null, items: [] });
  const key = randomUUID();
  const intent = { action: 'add', primary: true, image };
  const [first, retry] = await Promise.all([
    change(intent, key),
    change(intent, key),
  ]);
  expect(await retry.json()).toEqual(await first.json());
  expect((await change({ ...intent, primary: false }, key)).status()).toBe(409);
  expect(first.ok()).toBe(true);
  const { primary: originalId } = await first.json();
  const downloaded = await read(originalId);
  expect(downloaded.headers()['cache-control']).toBe('private, no-store');
  const payload = await downloaded.json();
  const decoded = await sharp(Buffer.from(payload.base64, 'base64')).metadata();
  expect(decoded.format).toBe('webp');
  expect(decoded.exif).toBeUndefined();
  const ref = admin
    .firestore()
    .doc('workspace/' + uid + '/dogs/' + dogId + '/privatePhotos/gallery');
  const direct =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/' +
    ref.path;
  expect((await request.get(direct, { headers })).status()).toBe(403);
  const attachment = await (
    await change({ action: 'add', primary: false, image })
  ).json();
  expect(attachment.items).toHaveLength(2);
  const second = attachment.items[1].id;
  const competing = await Promise.all([
    change({ action: 'add', primary: true, image }),
    change({ action: 'add', primary: true, image }),
  ]);
  expect(competing.map((response) => response.status())).toEqual([200, 200]);
  const primaries = await Promise.all(
    competing.map(async (response) => (await response.json()).primary),
  );
  expect(new Set(primaries).size).toBe(2);
  const replacement = await (await read()).json();
  const superseded = primaries.find((id) => id !== replacement.primary);
  await expect(
    readPrivateImage(uid, { kind: 'dog', dogId }, superseded),
  ).rejects.toMatchObject({ code: 404 });
  expect(replacement.items).toHaveLength(2);
  expect((await read(originalId)).status()).toBe(404);
  await expect(
    readPrivateImage(uid, { kind: 'dog', dogId }, originalId),
  ).rejects.toMatchObject({ code: 404 });
  expect((await ref.get()).data()).toEqual(replacement);
  expect((await ref.collection('images').doc(originalId).get()).exists).toBe(
    false,
  );
  expect((await change({ action: 'make-primary', id: second })).ok()).toBe(
    true,
  );
  const removed = await (await change({ action: 'remove', id: second })).json();
  expect(removed.primary).toBe(replacement.primary);
  expect((await ref.collection('images').doc(second).get()).exists).toBe(false);
  expect(
    await (await change({ action: 'remove', id: replacement.primary })).json(),
  ).toEqual({ primary: null, items: [] });
  expect((await ref.collection('images').get()).empty).toBe(true);
});
