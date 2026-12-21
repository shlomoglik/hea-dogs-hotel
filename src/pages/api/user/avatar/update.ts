import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import {
  photoInput,
  requirePrivateImageEmulator,
  sanitizePrivateImage,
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
    if (input.action === 'remove') await ref.delete();
    else {
      const { bytes } = await sanitizePrivateImage(input.image);
      await ref.set({ bytes });
    }
    return { saved: true };
  },
);
