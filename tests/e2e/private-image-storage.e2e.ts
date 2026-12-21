import { test, expect } from '@playwright/test';
import sharp from 'sharp';
import {
  demoImageBucket,
  readPrivateImage,
  removePrivateImage,
  stagePrivateImage,
} from '../../src/lib/api/privateImageStorage';
import admin from '../../src/lib/firebase/admin';
import { token } from './helpers';

test('private storage keeps derivatives isolated and denies direct client access', async () => {
  const owner = 'demo-image-storage-owner';
  const other = 'demo-image-storage-other';
  const avatar = { kind: 'avatar' } as const;
  const dog = { kind: 'dog', dogId: 'demo-dog' } as const;
  const input = await sharp({
    create: { width: 8, height: 6, channels: 3, background: '#145744' },
  })
    .jpeg()
    .toBuffer();
  const photo = {
    mime: 'image/jpeg',
    base64: input.toString('base64'),
  } as const;
  const staged = await stagePrivateImage(owner, avatar, photo);
  const replacement = await stagePrivateImage(owner, avatar, photo);
  const gallery = await stagePrivateImage(owner, dog, photo);
  try {
    expect(new Set([staged.id, replacement.id, gallery.id]).size).toBe(3);
    const image = await sharp(
      await readPrivateImage(owner, avatar, staged.id),
    ).metadata();
    expect(image).toMatchObject({ format: 'webp', width: 8, height: 6 });
    await expect(
      readPrivateImage(other, avatar, staged.id),
    ).rejects.toMatchObject({ code: 404 });
    await expect(readPrivateImage(owner, dog, staged.id)).rejects.toMatchObject(
      { code: 404 },
    );

    const path = 'workspace/' + owner + '/avatar/' + staged.id + '.webp';
    const [metadata] = await admin
      .storage()
      .bucket(demoImageBucket)
      .file(path)
      .getMetadata();
    expect(metadata.contentType).toBe('image/webp');
    expect(metadata.metadata?.firebaseStorageDownloadTokens).toBeUndefined();
    const root = 'http://127.0.0.1:9199/v0/b/' + demoImageBucket + '/o';
    const object = root + '/' + encodeURIComponent(path);
    for (const bearer of [undefined, await token(owner), await token(other)]) {
      const headers: Record<string, string> = bearer
        ? { Authorization: 'Firebase ' + bearer }
        : {};
      for (const url of [root, object + '?alt=media']) {
        expect((await fetch(url, { headers })).status).toBe(403);
      }
      expect((await fetch(object, { headers, method: 'DELETE' })).status).toBe(
        403,
      );
      expect(
        (
          await fetch(root + '?name=' + encodeURIComponent(path), {
            headers: { ...headers, 'Content-Type': 'image/jpeg' },
            method: 'POST',
            body: new Uint8Array(input),
          })
        ).status,
      ).toBe(403);
    }
    await removePrivateImage(owner, avatar, staged.id);
    await removePrivateImage(owner, avatar, staged.id);
    await expect(
      readPrivateImage(owner, avatar, staged.id),
    ).rejects.toMatchObject({ code: 404 });
    expect(
      (await readPrivateImage(owner, avatar, replacement.id)).length,
    ).toBeGreaterThan(0);
    expect(
      (await readPrivateImage(owner, dog, gallery.id)).length,
    ).toBeGreaterThan(0);
  } finally {
    await Promise.all([
      removePrivateImage(owner, avatar, staged.id),
      removePrivateImage(owner, avatar, replacement.id),
      removePrivateImage(owner, dog, gallery.id),
    ]);
  }
});
