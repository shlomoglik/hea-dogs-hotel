import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import { keySchema } from '@/lib/boarding/model';
import { readDogPhotos } from '@/lib/api/dogPhotos';

export default endpoint(
  'GET',
  'signedIn',
  z.strictObject({
    dogId: keySchema,
    id: z.uuid().optional(),
  }),
  (context, { dogId, id }) => readDogPhotos(context, dogId, id),
);
