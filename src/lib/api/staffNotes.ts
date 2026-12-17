import type { Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { keySchema, BoardingError } from '../boarding/model';
import { bookingsFor, readBooking } from './records';

export const bookingTarget = z.strictObject({
  ownerId: keySchema,
  id: keySchema,
});
export async function notesFor(
  db: Firestore,
  { id, ownerId }: z.output<typeof bookingTarget>,
) {
  const ref = bookingsFor(db, ownerId).doc(id);
  const booking = readBooking(await ref.get());
  if (booking.status === 'draft') throw new BoardingError('notFound', 404);
  return ref.collection('staffNotes');
}
