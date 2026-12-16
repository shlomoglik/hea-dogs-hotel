import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { affected, type IRestriction } from '../boarding/calendar';
import type { IStay } from '../boarding/dates';
import { BoardingError } from '../boarding/model';

export const calendarRevision = (db: Firestore) => db.doc('settings/calendar');
export const restrictions = (db: Firestore) =>
  calendarRevision(db).collection('restrictions');

export async function readRestrictions(db: Firestore) {
  const result = await restrictions(db).orderBy('day').get();
  return result.docs.map((d) => d.data() as IRestriction);
}
export async function enforceDates(
  tx: Transaction,
  db: Firestore,
  stay: IStay,
) {
  // The revision write serializes changes even when the range query is initially empty.
  await tx.get(calendarRevision(db));
  const result = await tx.get(
    restrictions(db)
      .where('day', '>=', stay.startDate)
      .where('day', '<=', stay.endDate),
  );
  for (const row of result.docs) {
    const restriction = row.data() as IRestriction;
    if (restriction.mode !== 'review' && affected(stay, restriction))
      throw new BoardingError('restricted', 409);
  }
}
