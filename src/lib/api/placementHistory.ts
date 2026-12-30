import {
  Timestamp,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import { z } from 'zod';
import { BoardingError, keySchema } from '../boarding/model';
import { kennelSizes } from '../boarding/kennels';
import {
  overlap,
  type IHistoryEntry,
  type IInterval,
} from '../boarding/placementHistory';
import { bookingsFor, readBooking } from './records';

const instant = z
  .instanceof(Timestamp)
  .transform((t) => t.seconds * 1000000 + Math.floor(t.nanoseconds / 1000));
const stored = z.object({
  intervalId: keySchema,
  ownerId: keySchema,
  bookingId: keySchema,
  dogId: keySchema,
  kennelId: keySchema,
  label: z.string().min(1),
  size: z.enum(kennelSizes),
  dogName: z.string().min(1).optional(),
  startedAt: instant,
  endedAt: instant.optional(),
});

function interval(doc: QueryDocumentSnapshot, asOf: number): IInterval {
  const { startedAt, endedAt, dogName, ...row } = stored.parse(doc.data());
  if (
    row.intervalId !== doc.id ||
    startedAt > asOf ||
    (endedAt !== undefined && (endedAt < startedAt || endedAt > asOf))
  )
    throw new BoardingError('unavailable', 503);
  return {
    ...row,
    dogName: dogName ?? row.dogId,
    start: startedAt,
    end: endedAt ?? null,
  };
}

export function placementHistory(
  db: Firestore,
  ownerId: string,
  bookingId: string,
): Promise<IHistoryEntry[]> {
  const records = db.collection('placementIntervals');
  return db.runTransaction(
    async (tx) => {
      const stay = readBooking(
        await tx.get(bookingsFor(db, ownerId).doc(bookingId)),
      );
      if (!['checked_in', 'done'].includes(stay.status) || stay.archived)
        return [];
      const snapshot = await tx.get(
        records
          .where('bookingId', '==', bookingId)
          .where('ownerId', '==', ownerId),
      );
      const asOf = instant.parse(snapshot.readTime);
      const own = snapshot.docs
        .map((d) => interval(d, asOf))
        .sort((a, b) => a.start - b.start);
      const rooms = new Map<string, IInterval[]>();
      for (const row of own) {
        if (rooms.has(row.kennelId)) continue;
        const others = await tx.get(
          records.where('kennelId', '==', row.kennelId),
        );
        rooms.set(
          row.kennelId,
          others.docs.map((d) => interval(d, asOf)),
        );
      }
      return own.map((row) => {
        const { intervalId, dogName, label, size, start, end } = row;
        const shared = (rooms.get(row.kennelId) ?? [])
          .flatMap((other) => overlap(row, other, asOf) ?? [])
          .sort((a, b) => a.start - b.start);
        return { intervalId, dogName, label, size, start, end, shared };
      });
    },
    { readOnly: true },
  );
}
