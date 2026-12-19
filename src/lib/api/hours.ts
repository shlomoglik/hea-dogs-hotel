import type { Firestore } from 'firebase-admin/firestore';
import { hoursSchema, type IHours } from '../boarding/hours';
import { checkRevision, BoardingError } from '../boarding/model';

const days = (db: Firestore) => db.collection('settings/openingHours/days');

function readDay(id: string, data: unknown) {
  const parsed = hoursSchema.safeParse(data);
  if (!parsed.success || parsed.data.day !== id)
    throw new BoardingError('unavailable', 503);
  return parsed.data;
}

export async function readHours(db: Firestore) {
  const result = await days(db).get();
  return result.docs.map((row) => readDay(row.id, row.data()));
}

export async function updateHours(
  db: Firestore,
  actorId: string,
  input: IHours,
) {
  const ref = days(db).doc(input.day);
  return db.runTransaction(async (tx) => {
    const previous = await tx.get(ref);
    const current = previous.exists
      ? readDay(ref.id, previous.data())
      : undefined;
    checkRevision(input.revision, current?.revision ?? 0);
    if (input.windows === null && !current?.windows)
      throw new BoardingError('invalidState', 409);
    const next = { ...input, revision: input.revision + 1 };
    tx.set(ref, next);
    tx.create(ref.collection('audit').doc(), {
      ...next,
      actorId,
      at: new Date().toISOString(),
    });
    return next;
  });
}
