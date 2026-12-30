import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import { approvedCopy } from '@/lib/api/agreements';
import { bookingsFor, readBooking } from '@/lib/api/records';
import { BoardingError, keySchema } from '@/lib/boarding/model';

export default endpoint(
  'GET',
  'signedIn',
  z.strictObject({ id: keySchema, ownerId: keySchema.optional() }),
  async ({ db, actor }, { id, ownerId }) => {
    if (ownerId !== undefined && !actor.capabilities.includes('deskRead'))
      throw new BoardingError('forbidden', 403);
    const ref = bookingsFor(db, ownerId ?? actor.uid).doc(id);
    return db.runTransaction(
      async (tx) => {
        const booking = readBooking(await tx.get(ref));
        if (!booking.acknowledgement || booking.status === 'draft')
          throw new BoardingError('notFound', 404);
        const copy = await approvedCopy(tx, db, booking.acknowledgement);
        if (!copy) throw new BoardingError('agreementUnavailable', 409);
        return copy;
      },
      { readOnly: true },
    );
  },
);
