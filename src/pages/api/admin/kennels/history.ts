import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import { placementHistory } from '@/lib/api/placementHistory';
import { keySchema } from '@/lib/boarding/model';
export default endpoint(
  'GET',
  'deskRead',
  z.strictObject({ ownerId: keySchema, bookingId: keySchema }),
  ({ db }, { ownerId, bookingId }) => placementHistory(db, ownerId, bookingId),
);
