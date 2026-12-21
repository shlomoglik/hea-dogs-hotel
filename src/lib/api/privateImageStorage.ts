import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import admin from '../firebase/admin';
import { demoProject } from '../firebase/target';
import { BoardingError, keySchema } from '../boarding/model';
import {
  photoInput,
  requirePrivateImageEmulator,
  sanitizePrivateImage,
} from './privateImage';

export const demoImageBucket = demoProject + '.appspot.com';

export type ImageScope = { kind: 'avatar' } | { kind: 'dog'; dogId: string };

function privateImageFile(ownerUid: string, scope: ImageScope, id: string) {
  requirePrivateImageEmulator();
  if (
    process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199' ||
    (process.env.STORAGE_EMULATOR_HOST &&
      process.env.STORAGE_EMULATOR_HOST !== 'http://127.0.0.1:9199')
  )
    throw new BoardingError('unavailable', 503);
  if (
    !keySchema.safeParse(ownerUid).success ||
    !z.uuid().safeParse(id).success ||
    (scope.kind === 'dog' && !keySchema.safeParse(scope.dogId).success)
  )
    throw new BoardingError('invalid');
  const folder = scope.kind === 'avatar' ? 'avatar' : 'dogs/' + scope.dogId;
  return admin
    .storage()
    .bucket(demoImageBucket)
    .file('workspace/' + ownerUid + '/' + folder + '/' + id + '.webp');
}

// Call only after authorizing the owner and any dog. The adapter accepts no
// bucket or object path from clients. Each replacement uses a new object ID.
export async function stagePrivateImage(
  ownerUid: string,
  scope: ImageScope,
  input: z.output<typeof photoInput>,
  id: string = randomUUID(),
) {
  const file = privateImageFile(ownerUid, scope, id);
  const { bytes, width, height } = await sanitizePrivateImage(input);
  await file.save(bytes, {
    resumable: false,
    preconditionOpts: { ifGenerationMatch: 0 },
    metadata: { contentType: 'image/webp', cacheControl: 'private, no-store' },
  });
  return { id, width, height, size: bytes.length };
}

export async function readPrivateImage(
  ownerUid: string,
  scope: ImageScope,
  id: string,
) {
  const [bytes] = await privateImageFile(ownerUid, scope, id).download();
  return bytes;
}

export async function removePrivateImage(
  ownerUid: string,
  scope: ImageScope,
  id: string,
) {
  await privateImageFile(ownerUid, scope, id).delete({ ignoreNotFound: true });
}
