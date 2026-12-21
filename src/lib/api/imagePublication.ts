import { createHash, randomUUID } from 'node:crypto';
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { z } from 'zod';
import { BoardingError } from '../boarding/model';
import { photoInput } from './privateImage';
import {
  removePrivateImage,
  stagePrivateImage,
  type ImageScope,
} from './privateImageStorage';

type Upload = Awaited<ReturnType<typeof stagePrivateImage>>;

// Each manifest owns its journal. An entry is removed in the same commit
// that publishes its object. A retired ID can never be published again.
export async function publishImageChange<T>(
  manifest: DocumentReference,
  uid: string,
  scope: ImageScope,
  input: z.output<typeof photoInput> | undefined,
  request: { key: unknown; payload: unknown },
  change: (
    tx: Transaction,
    upload: Upload | undefined,
  ) => Promise<{
    result: T;
    retired?: string;
  }>,
) {
  const key = z.uuid().optional().safeParse(request.key);
  if (!key.success) throw new BoardingError('invalid');
  const receipt = key.data
    ? manifest.collection('imageReceipts').doc(key.data)
    : undefined;
  const fingerprint = receipt
    ? createHash('sha256').update(JSON.stringify(request.payload)).digest('hex')
    : undefined;
  const journal = manifest.collection('objectCleanup');
  const pending = input ? journal.doc(randomUUID()) : undefined;
  let uploaded = false;
  try {
    if (pending) await pending.create({ state: 'pending' });
    const upload =
      input && pending
        ? await stagePrivateImage(uid, scope, input, pending.id)
        : undefined;
    uploaded = !!upload;
    return await manifest.firestore.runTransaction(async (tx) => {
      if (pending && (await tx.get(pending)).get('state') !== 'pending') {
        throw new BoardingError('conflict', 409);
      }
      if (receipt) {
        const saved = await tx.get(receipt);
        if (saved.exists) {
          if (saved.get('fingerprint') !== fingerprint)
            throw new BoardingError('conflict', 409);
          if (pending) tx.update(pending, { state: 'delete' });
          return saved.get('result') as T;
        }
      }
      const { result, retired } = await change(tx, upload);
      if (receipt) tx.create(receipt, { fingerprint, result });
      if (pending) tx.delete(pending);
      if (retired) tx.set(journal.doc(retired), { state: 'delete' });
      return result;
    });
  } catch (error) {
    if (
      pending &&
      (uploaded || (error instanceof BoardingError && error.code === 'invalid'))
    ) {
      // A lost commit response is ambiguous. Only reclaim an object whose
      // pending entry survived the transaction; never delete a published ID.
      await manifest.firestore
        .runTransaction(async (tx) => {
          if ((await tx.get(pending)).get('state') === 'pending') {
            tx.update(pending, { state: 'delete' });
          }
        })
        .catch(() => undefined);
    }
    throw error;
  } finally {
    await cleanImageObjects(manifest, uid, scope).catch(() => undefined);
  }
}

export async function cleanImageObjects(
  manifest: DocumentReference,
  uid: string,
  scope: ImageScope,
) {
  const retired = await manifest
    .collection('objectCleanup')
    .where('state', '==', 'delete')
    .limit(8)
    .get();
  await Promise.all(
    retired.docs.map(async (entry) => {
      await removePrivateImage(uid, scope, entry.id);
      await entry.ref.delete();
    }),
  );
}

// Run only with all image writers stopped. A pending upload can still be
// in flight, even if its client already received a network error.
export async function recoverStoppedImageWrites(
  manifest: DocumentReference,
  uid: string,
  scope: ImageScope,
) {
  const pending = await manifest
    .collection('objectCleanup')
    .where('state', '==', 'pending')
    .limit(8)
    .get();
  const batch = manifest.firestore.batch();
  for (const entry of pending.docs)
    batch.update(entry.ref, { state: 'delete' });
  if (pending.size) await batch.commit();
  await cleanImageObjects(manifest, uid, scope);
}
