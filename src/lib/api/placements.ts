import {
  FieldValue,
  type Firestore,
  type Transaction,
  type DocumentSnapshot,
} from 'firebase-admin/firestore';
import { BoardingError, checkRevision, type IBooking } from '../boarding/model';
import { compareKennels, kennelSchema } from '../boarding/kennels';
import type { IBoard, IPlacementCommand } from '../boarding/placements';
import { bookingsFor, readBooking } from './records';
import { signalStaffChange } from './bookingSignals';

const dogKey = (uid: string, id: string) => uid + '.' + id;
const current = (db: Firestore) => db.collection('currentPlacements');
const versions = (db: Firestore) => db.collection('kennelOccupancy');
const intervals = (db: Firestore) => db.collection('placementIntervals');

export function readBoard(db: Firestore): Promise<IBoard> {
  return db.runTransaction(
    async (tx) => {
      const [inventory, active, revisions, bookings] = await Promise.all([
        tx.get(db.collection('kennels')),
        tx.get(current(db)),
        tx.get(versions(db)),
        tx.get(
          db.collectionGroup('invitations').where('status', '==', 'checked_in'),
        ),
      ]);
      const placements = new Map(active.docs.map((d) => [d.id, d]));
      const generation = new Map(
        revisions.docs.map((d) => [d.id, d.get('revision')]),
      );
      const rooms = inventory.docs
        .map((doc) => kennelSchema.parse(doc.data()))
        .filter((room) => !room.archived)
        .sort(compareKennels)
        .map((room) => ({
          ...room,
          occupancyRevision: generation.get(room.id) ?? 0,
          count: active.docs.filter((doc) => doc.get('kennelId') === room.id)
            .length,
        }));
      const guests = bookings.docs
        .map(readBooking)
        .filter((b) => !b.archived)
        .flatMap((b) =>
          b.dogs.map((dog) => {
            const dogId = dog.dogId || dog.id;
            const pointer = placements.get(dogKey(b.ownerId, dogId));
            const blocked = !!pointer && pointer.get('bookingId') !== b.id;
            return {
              ownerId: b.ownerId,
              ownerName: b.ownerName,
              bookingId: b.id,
              bookingRevision: b.revision,
              dogId,
              dogName: dog.dogName,
              blocked,
              intervalId: blocked ? null : (pointer?.get('intervalId') ?? null),
              kennelId: blocked ? null : (pointer?.get('kennelId') ?? null),
            };
          }),
        );
      if (
        guests.filter(
          (g) => g.kennelId !== null && rooms.some((r) => r.id === g.kennelId),
        ).length !== active.size
      )
        throw new BoardingError('unavailable', 503);
      return { rooms, guests };
    },
    { readOnly: true },
  );
}

function bump(tx: Transaction, db: Firestore, id: string) {
  tx.set(
    versions(db).doc(id),
    { revision: FieldValue.increment(1) },
    { merge: true },
  );
}

function end(
  tx: Transaction,
  db: Firestore,
  pointer: DocumentSnapshot,
  actorId: string,
  reason: 'move' | 'checkout',
) {
  tx.update(intervals(db).doc(pointer.get('intervalId')), {
    endedAt: FieldValue.serverTimestamp(),
    endedBy: actorId,
    endReason: reason,
  });
  bump(tx, db, pointer.get('kennelId'));
}

export async function checkoutPlacements(
  tx: Transaction,
  db: Firestore,
  booking: IBooking,
  actorId: string,
) {
  const keys = new Set(
    booking.dogs.map((d) => dogKey(booking.ownerId, d.dogId || d.id)),
  );
  if (!keys.size) return;
  const pointers = await tx.getAll(
    ...Array.from(keys, (key) => current(db).doc(key)),
  );
  for (const pointer of pointers) {
    if (!pointer.exists || pointer.get('bookingId') !== booking.id) continue;
    end(tx, db, pointer, actorId, 'checkout');
    tx.delete(pointer.ref);
  }
}

export function placeDog(
  db: Firestore,
  actorId: string,
  input: IPlacementCommand,
) {
  const { ownerId, bookingId, dogId, kennelId, override } = input;
  const receipt = db
    .collection('placementCommands')
    .doc(actorId + '.' + input.requestId);
  const pointer = current(db).doc(dogKey(ownerId, dogId));
  const interval = intervals(db).doc();
  return db.runTransaction(async (tx) => {
    const replay = await tx.get(receipt);
    const payload = JSON.stringify(input);
    if (replay.exists) {
      if (replay.get('payload') !== payload)
        throw new BoardingError('conflict', 409);
      return { intervalId: replay.get('intervalId') };
    }
    const [stay, old, target, version] = await tx.getAll(
      bookingsFor(db, ownerId).doc(bookingId),
      pointer,
      db.collection('kennels').doc(kennelId),
      versions(db).doc(kennelId),
    );
    const booking = readBooking(stay);
    checkRevision(input.bookingRevision, booking.revision);
    const dog = booking.dogs.find((d) => (d.dogId || d.id) === dogId);
    if (booking.archived || booking.status !== 'checked_in' || !dog)
      throw new BoardingError('invalidState', 409);
    if (
      (old.get('intervalId') ?? null) !== input.intervalId ||
      (old.exists && old.get('bookingId') !== bookingId)
    )
      throw new BoardingError('conflict', 409);
    if (
      !target.exists ||
      target.get('archived') ||
      old.get('kennelId') === kennelId
    )
      throw new BoardingError('invalidState', 409);
    const room = kennelSchema.parse(target.data());
    checkRevision(input.kennelRevision, room.revision);
    checkRevision(input.occupancyRevision, version.get('revision') ?? 0);
    const occupants = await tx.get(
      current(db).where('kennelId', '==', kennelId),
    );
    const targetCount = occupants.size + 1;
    if (targetCount > room.capacity) {
      if (
        !override ||
        override.capacity !== room.capacity ||
        override.targetCount !== targetCount
      )
        throw new BoardingError('conflict', 409);
    } else if (override) throw new BoardingError('conflict', 409);
    const record = {
      ownerId,
      bookingId,
      dogId,
      kennelId,
      intervalId: interval.id,
    };
    if (old.exists) end(tx, db, old, actorId, 'move');
    tx.create(interval, {
      ...record,
      dogName: dog.dogName,
      label: room.label,
      size: room.size,
      capacity: room.capacity,
      targetCount,
      actorId,
      startedAt: FieldValue.serverTimestamp(),
      action: old.exists ? 'move' : 'assign',
      override: override ?? null,
    });
    tx.set(pointer, record);
    bump(tx, db, kennelId);
    tx.create(receipt, { payload, intervalId: interval.id });
    signalStaffChange(tx, db);
    return { intervalId: interval.id };
  });
}
