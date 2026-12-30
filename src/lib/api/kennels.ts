import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { z } from 'zod';
import { BoardingError, checkRevision } from '../boarding/model';
import {
  compareKennels,
  kennelSchema,
  labelKey,
  type kennelCommand,
} from '../boarding/kennels';
import { signalStaffChange } from './bookingSignals';

function read(id: string, data: unknown) {
  const row = kennelSchema.safeParse(data);
  if (!row.success || row.data.id !== id)
    throw new BoardingError('unavailable', 503);
  return row.data;
}

export async function listKennels(db: Firestore) {
  const result = await db.collection('kennels').get();
  return result.docs
    .map((doc) => read(doc.id, doc.data()))
    .sort(compareKennels);
}

export function changeKennel(
  db: Firestore,
  actorId: string,
  input: z.infer<typeof kennelCommand>,
) {
  const rooms = db.collection('kennels');
  const ref = input.action === 'create' ? rooms.doc() : rooms.doc(input.id);
  const claim = (label: string) =>
    db
      .collection('kennelLabels')
      .doc('label-' + encodeURIComponent(labelKey(label)));
  return db.runTransaction(async (tx) => {
    const previous = await tx.get(ref);
    const old = previous.exists ? read(ref.id, previous.data()) : undefined;
    if (input.action === 'create') {
      if (old) throw new BoardingError('conflict', 409);
    } else {
      if (!old) throw new BoardingError('notFound', 404);
      checkRevision(input.revision, old.revision);
      if (old.archived !== (input.action === 'restore'))
        throw new BoardingError('invalidState', 409);
      if (input.action === 'archive') {
        const occupants = await tx.get(
          db
            .collection('currentPlacements')
            .where('kennelId', '==', ref.id)
            .limit(1),
        );
        if (!occupants.empty) throw new BoardingError('kennelOccupied', 409);
      }
    }
    const fields =
      'label' in input
        ? { label: input.label, size: input.size, capacity: input.capacity }
        : old;
    const next = kennelSchema.parse({
      ...fields,
      id: ref.id,
      revision: (old?.revision ?? 0) + 1,
      archived: input.action === 'archive',
    });
    const target = claim(next.label);
    if (!old || target.id !== claim(old.label).id) {
      if ((await tx.get(target)).exists)
        throw new BoardingError('kennelDuplicate', 409);
      if (old) tx.delete(claim(old.label));
      tx.create(target, { id: ref.id });
    }
    tx.set(ref, next);
    tx.create(ref.collection('audit').doc(), {
      ...next,
      action: input.action,
      actorId,
      at: FieldValue.serverTimestamp(),
    });
    signalStaffChange(tx, db);
    return next;
  });
}
