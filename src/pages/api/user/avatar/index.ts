import { endpoint, empty } from '@/lib/api/endpoint';
import { requirePrivateImageEmulator } from '@/lib/api/privateImage';
import { workspace } from '@/lib/api/records';
import type { PrivateImage } from '@/lib/boarding/privateImage';

export default endpoint('GET', 'signedIn', empty, async ({ db, actor }) => {
  requirePrivateImageEmulator();
  const record = await workspace(db, actor.uid)
    .collection('privateImages')
    .doc('avatar')
    .get();
  const image: PrivateImage | null = record.exists
    ? {
        mime: 'image/webp',
        base64: Buffer.from(record.get('bytes')).toString('base64'),
      }
    : null;
  return { image };
});
