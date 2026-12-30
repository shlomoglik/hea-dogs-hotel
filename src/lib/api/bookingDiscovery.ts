import { FieldPath } from 'firebase-admin/firestore';
import { z } from 'zod';
import { calendarDate } from '../boarding/formDates';
import { BoardingError, keySchema, statuses } from '../boarding/model';
import type { ICustomerContext } from './endpoint';
import { bookingsFor, readBooking } from './records';

export const isoDay = z.string().refine((date) => calendarDate(date) === date);
const cursor = z.strictObject({ startDate: isoDay, id: keySchema });
export const bookingDiscoveryInput = z.strictObject({
  from: isoDay.optional(),
  through: isoDay.optional(),
  status: z.enum(statuses).optional(),
  limit: z.number().int().min(1).max(20).default(10),
  after: cursor.optional(),
});

export async function discoverBookings(
  { db, actor }: ICustomerContext,
  {
    from,
    through,
    status,
    limit,
    after,
  }: z.output<typeof bookingDiscoveryInput>,
) {
  if (from && through && from > through)
    throw new BoardingError('reversedDates');
  let query = bookingsFor(db, actor.uid)
    .orderBy('startDate', 'desc')
    .orderBy(FieldPath.documentId(), 'desc')
    .select(
      'startDate',
      'endDate',
      'sHour',
      'eHour',
      'status',
      'revision',
      'archived',
    );
  if (from) query = query.where('startDate', '>=', from);
  if (through) query = query.where('startDate', '<=', through);
  if (after) query = query.startAfter(after.startDate, after.id);
  // Legacy active rows may omit archived. Apply visibility and status on a
  // bounded scan rather than excluding them with a Firestore equality filter.
  const page = await query.limit(51).get();
  const bookings = [];
  let scanned = 0;
  for (const doc of page.docs.slice(0, 50)) {
    scanned++;
    const row = readBooking(doc);
    if (row.archived || (status && row.status !== status)) continue;
    const { startDate, endDate, sHour, eHour, revision } = row;
    bookings.push({
      id: doc.id,
      startDate,
      endDate,
      sHour,
      eHour,
      status: row.status,
      revision,
    });
    if (bookings.length === limit) break;
  }
  const last = page.docs[scanned - 1];
  return {
    bookings,
    next:
      last && scanned < page.size
        ? { startDate: last.get('startDate') as string, id: last.id }
        : null,
  };
}
