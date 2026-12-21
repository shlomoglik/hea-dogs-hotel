import { publishImageChange } from '@/lib/api/imagePublication';
import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import {
  photoInput,
  requirePrivateImageEmulator,
} from '@/lib/api/privateImage';
import { workspace } from '@/lib/api/records';
import { BoardingError } from '@/lib/boarding/model';

export const config = { api: { bodyParser: { sizeLimit: '720kb' } } };

const change = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('replace'), image: photoInput }),
  z.strictObject({ action: z.literal('remove') }),
]);

export default endpoint(
  'POST',
  'signedIn',
  change,
  async ({ db, actor, request }, input) => {
    requirePrivateImageEmulator();
    if (Object.keys(request.query).length) throw new BoardingError('invalid');
    const ref = workspace(db, actor.uid)
      .collection('privateImages')
      .doc('avatar');
    return publishImageChange(
      ref,
      actor.uid,
      { kind: 'avatar' },
      input.action === 'replace' ? input.image : undefined,
      { key: request.headers['idempotency-key'], payload: input },
      async (tx, image) => {
        const previous = await tx.get(ref);
        if (image) tx.set(ref, image);
        else tx.delete(ref);
        return { result: { saved: true }, retired: previous.get('id') };
      },
    );
  },
);
