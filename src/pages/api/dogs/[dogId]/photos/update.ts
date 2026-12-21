import { endpoint } from '@/lib/api/endpoint';
import { keySchema, BoardingError } from '@/lib/boarding/model';
import { changeDogPhotos, mutatePhoto } from '@/lib/api/dogPhotos';

export const config = { api: { bodyParser: { sizeLimit: '720kb' } } };

export default endpoint('POST', 'signedIn', mutatePhoto, (context, input) => {
  const dogId = keySchema.safeParse(context.request.query.dogId);
  if (!dogId.success) throw new BoardingError('invalid');
  return changeDogPhotos(
    context,
    dogId.data,
    input,
    context.request.headers['idempotency-key'],
  );
});
