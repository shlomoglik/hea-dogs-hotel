import { publishImageChange } from './imagePublication';
import { demoImageBucket, readPrivateImage } from './privateImageStorage';
import { z } from 'zod';
import type { ICustomerContext } from './endpoint';
import { dogsFor } from './records';
import { BoardingError } from '../boarding/model';
import { photoInput, privateImageBucket } from './privateImage';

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
  size: z.int().positive().optional(),
});
const gallerySchema = z.strictObject({
  primary: z.uuid().nullable(),
  items: z.array(metadata).max(8),
});
const emptyGallery = { primary: null, items: [] };

function refs({ db, actor }: ICustomerContext, dogId: string) {
  const bucket = privateImageBucket();
  const dog = dogsFor(db, actor.uid).doc(dogId);
  return {
    bucket,
    dog,
    gallery: dog.collection('privatePhotos').doc('gallery'),
  };
}

export async function readDogPhotos(
  context: ICustomerContext,
  dogId: string,
  id?: string,
) {
  const { bucket, dog, gallery } = refs(context, dogId);
  const result = await context.db.runTransaction(
    async (tx) => {
      const [ownerDog, manifest] = await tx.getAll(dog, gallery);
      if (!ownerDog.exists) throw new BoardingError('invalidDog', 404);
      const current = manifest.exists
        ? gallerySchema.parse(manifest.data())
        : emptyGallery;
      if (!id) return current;
      const item = current.items.find((item) => item.id === id);
      if (!item) throw new BoardingError('notFound', 404);
      if (item.size !== undefined) return { storedId: id };
      if (bucket !== demoImageBucket) throw new BoardingError('notFound', 404);
      const row = await tx.get(gallery.collection('images').doc(id));
      if (!row.exists) throw new BoardingError('notFound', 404);
      return {
        mime: 'image/webp',
        base64: Buffer.from(row.get('bytes')).toString('base64'),
      };
    },
    { readOnly: true },
  );
  if (!('storedId' in result) || !result.storedId) return result;
  const bytes = await readPrivateImage(
    context.actor.uid,
    { kind: 'dog', dogId },
    result.storedId,
  );
  return { mime: 'image/webp', base64: bytes.toString('base64') };
}

export async function changeDogPhotos(
  context: ICustomerContext,
  dogId: string,
  input: z.output<typeof mutatePhoto>,
  key?: unknown,
) {
  const { dog, gallery } = refs(context, dogId);
  if (!(await dog.get()).exists) throw new BoardingError('invalidDog', 404);
  const images = gallery.collection('images');
  return publishImageChange(
    gallery,
    context.actor.uid,
    { kind: 'dog', dogId },
    input.action === 'add' ? input.image : undefined,
    { key, payload: input },
    async (tx, upload) => {
      const [ownerDog, manifest] = await tx.getAll(dog, gallery);
      if (!ownerDog.exists) throw new BoardingError('invalidDog', 404);
      const current = manifest.exists
        ? gallerySchema.parse(manifest.data())
        : emptyGallery;
      let { primary, items } = current;
      let retired: string | undefined;
      const retire = (id: string) => {
        if (items.find((item) => item.id === id)?.size !== undefined)
          retired = id;
        else tx.delete(images.doc(id));
        items = items.filter((item) => item.id !== id);
      };
      if (input.action === 'add' && upload) {
        if (input.primary && primary) {
          retire(primary);
        }
        if (items.length >= 8) throw new BoardingError('invalidState', 409);
        items = [...items, upload];
        if (input.primary || !primary) primary = upload.id;
      } else if (input.action !== 'add') {
        if (!items.some(({ id }) => id === input.id))
          throw new BoardingError('notFound', 404);
        if (input.action === 'make-primary') primary = input.id;
        else {
          retire(input.id);
          if (primary === input.id) primary = items[0]?.id ?? null;
        }
      }
      const next = { primary, items };
      tx.set(gallery, next);
      return { result: next, retired };
    },
  );
}
