import {
  demoImageBucket,
  readPrivateImage,
} from '@/lib/api/privateImageStorage';
import { endpoint, empty } from '@/lib/api/endpoint';
import { privateImageBucket } from '@/lib/api/privateImage';
import { workspace } from '@/lib/api/records';
import type { PrivateImage } from '@/lib/boarding/privateImage';

export default endpoint('GET', 'signedIn', empty, async ({ db, actor }) => {
  const bucket = privateImageBucket();
  const record = await workspace(db, actor.uid)
    .collection('privateImages')
    .doc('avatar')
    .get();
  const image: PrivateImage | null =
    record.exists && (record.get('id') || bucket === demoImageBucket)
      ? {
          mime: 'image/webp',
          base64: (record.get('id')
            ? await readPrivateImage(
                actor.uid,
                { kind: 'avatar' },
                record.get('id'),
              )
            : Buffer.from(record.get('bytes'))
          ).toString('base64'),
        }
      : null;
  return { image };
});
