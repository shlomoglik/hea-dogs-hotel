import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { hoursSchema, weekdayForDate, type IHours } from '../boarding/hours';
import { checkRevision, BoardingError } from '../boarding/model';
import type { IStay } from '../boarding/dates';
import { evaluateHandoffHours } from './handoffHours';

const days = (db: Firestore) => db.collection('settings/openingHours/days');

function parseDay(id: string, data: unknown) {
  const parsed = hoursSchema.safeParse(data);
  return parsed.success && parsed.data.day === id ? parsed.data : undefined;
}

function readDay(id: string, data: unknown) {
  const rule = parseDay(id, data);
  if (!rule) throw new BoardingError('unavailable', 503);
  return rule;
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

// Read the same documents updated by the manager, including absent overrides.
// This keeps the decision serializable with changes to either endpoint.
export async function enforceHandoffHours(
  tx: Transaction,
  db: Firestore,
  stay: IStay,
) {
  const endpoints = [stay.startDate, stay.endDate];
  const keys = new Set(endpoints.flatMap((day) => [day, weekdayForDate(day)]));
  const docs = await tx.getAll(...[...keys].map((day) => days(db).doc(day)));
  const rules: IHours[] = [];
  const unclear = new Set<string>();
  for (const doc of docs) {
    if (!doc.exists) continue;
    const rule = parseDay(doc.id, doc.data());
    if (rule) rules.push(rule);
    else unclear.add(doc.id);
  }
  const result = evaluateHandoffHours(rules, stay);
  if (result.kind === 'invalid-stay') throw new BoardingError(result.error);

  // A damaged dated rule may have replaced the weekly hours. Only a valid
  // dated override can settle this endpoint when its weekly rule is unclear.
  function isKnown(day: string) {
    return (
      !unclear.has(day) &&
      (!unclear.has(weekdayForDate(day)) ||
        rules.some((rule) => rule.day === day && rule.windows !== null))
    );
  }
  if (
    isKnown(stay.startDate) &&
    (result.arrival === 'closed' || result.arrival === 'outside-hours')
  )
    throw new BoardingError('arrivalOutsideHours', 409);
  if (
    isKnown(stay.endDate) &&
    (result.pickup === 'closed' || result.pickup === 'outside-hours')
  )
    throw new BoardingError('pickupOutsideHours', 409);
}
