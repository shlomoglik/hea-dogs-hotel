import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import type { ICustomerContext } from './endpoint';
import { dogsFor } from './records';
import { BoardingError } from '../boarding/model';
import { serverTarget } from '../firebase/target';

export const photoInput = z.strictObject({
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  base64: z
    .string()
    .min(4)
    .max(699052)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});

async function sanitize(input: z.output<typeof photoInput>) {
  const bytes = Buffer.from(input.base64, 'base64');
  if (bytes.length > 512 * 1024 || bytes.toString('base64') !== input.base64)
    throw new BoardingError('invalid');
  try {
    const image = sharp(bytes, {
      limitInputPixels: 12_000_000,
      failOn: 'warning',
    });
    const info = await image.metadata();
    if ('image/' + info.format !== input.mime || (info.pages ?? 1) !== 1)
      throw new Error('Unsupported image');
    const result = await image
      .rotate()
      .resize(1024, 1024, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 75 })
      .toBuffer({ resolveWithObject: true });
    if (result.data.length > 384 * 1024) throw new Error('Image too large');
    return {
      bytes: result.data,
      width: result.info.width,
      height: result.info.height,
    };
  } catch {
    throw new BoardingError('invalid');
  }
}

export const mutatePhoto = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('add'),
    primary: z.boolean(),
    image: photoInput,
  }),
  z.strictObject({ action: z.enum(['remove', 'make-primary']), id: z.uuid() }),
]);

const metadata = z.object({
  id: z.uuid(),
  width: z.int().positive(),
  height: z.int().positive(),
});
const gallerySchema = z.strictObject({
  primary: z.uuid().nullable(),
  items: z.array(metadata).max(8),
});
const emptyGallery = { primary: null, items: [] };

function refs({ db, actor }: ICustomerContext, dogId: string) {
  if (
    serverTarget(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, process.env)
      .mode !== 'emulator'
  )
    throw new BoardingError('unavailable', 503);
  const dog = dogsFor(db, actor.uid).doc(dogId);
  return { dog, gallery: dog.collection('privatePhotos').doc('gallery') };
}

export function readDogPhotos(
  context: ICustomerContext,
  dogId: string,
  id?: string,
) {
  const { dog, gallery } = refs(context, dogId);
  return context.db.runTransaction(
    async (tx) => {
      const [ownerDog, manifest] = await tx.getAll(dog, gallery);
      if (!ownerDog.exists) throw new BoardingError('invalidDog', 404);
      const current = manifest.exists
        ? gallerySchema.parse(manifest.data())
        : emptyGallery;
      if (!id) return current;
      if (!current.items.some((item) => item.id === id))
        throw new BoardingError('notFound', 404);
      const row = await tx.get(gallery.collection('images').doc(id));
      if (!row.exists) throw new BoardingError('notFound', 404);
      return {
        mime: 'image/webp',
        base64: Buffer.from(row.get('bytes')).toString('base64'),
      };
    },
    { readOnly: true },
  );
}

export async function changeDogPhotos(
  context: ICustomerContext,
  dogId: string,
  input: z.output<typeof mutatePhoto>,
) {
  const { dog, gallery } = refs(context, dogId);
  if (!(await dog.get()).exists) throw new BoardingError('invalidDog', 404);
  const upload = input.action === 'add' ? await sanitize(input.image) : null;
  const imageId = randomUUID();
  const images = gallery.collection('images');
  return context.db.runTransaction(async (tx) => {
    const [ownerDog, manifest] = await tx.getAll(dog, gallery);
    if (!ownerDog.exists) throw new BoardingError('invalidDog', 404);
    const current = manifest.exists
      ? gallerySchema.parse(manifest.data())
      : emptyGallery;
    let { primary, items } = current;
    if (input.action === 'add' && upload) {
      if (input.primary && primary) {
        tx.delete(images.doc(primary));
        items = items.filter(({ id }) => id !== primary);
      }
      if (items.length >= 8) throw new BoardingError('invalidState', 409);
      const { bytes, ...dimensions } = upload;
      items = [...items, { id: imageId, ...dimensions }];
      tx.create(images.doc(imageId), { bytes });
      if (input.primary || !primary) primary = imageId;
    } else if (input.action !== 'add') {
      if (!items.some(({ id }) => id === input.id))
        throw new BoardingError('notFound', 404);
      if (input.action === 'make-primary') primary = input.id;
      else {
        tx.delete(images.doc(input.id));
        items = items.filter(({ id }) => id !== input.id);
        if (primary === input.id) primary = items[0]?.id ?? null;
      }
    }
    const next = { primary, items };
    tx.set(gallery, next);
    return next;
  });
}
