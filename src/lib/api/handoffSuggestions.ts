import type { Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import {
  dateError,
  hotelDay,
  hotelZone,
  localInstant,
  moveDay,
} from '../boarding/dates';
import { handoffTime } from '../boarding/handoffAvailability';
import { handoffSearch, nextHandoffSlot } from '../boarding/nextHandoff';
import { BoardingError } from '../boarding/model';
import { isoDay } from './bookingDiscovery';
import { enforceHandoffHours, readHandoffDays } from './hours';
import { enforceDates } from './restrictions';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const handoffSuggestionInput = z.strictObject({
  handoff: z.enum(['arrival', 'pickup']),
  date: isoDay.optional(),
  time: time.optional(),
  opposite: z.strictObject({ date: isoDay, time: time.optional() }).optional(),
});

export async function suggestHandoff(
  db: Firestore,
  { handoff, date, time, opposite }: z.output<typeof handoffSuggestionInput>,
  now = new Date(),
) {
  const anchor = date ?? hotelDay(now);
  if (anchor < hotelDay(now) || (opposite && opposite.date < hotelDay(now)))
    throw new BoardingError('pastDate');
  if (opposite) {
    const lower = anchor < opposite.date ? anchor : opposite.date;
    const upper = anchor > opposite.date ? anchor : opposite.date;
    if (upper > moveDay(lower, 366)) throw new BoardingError('invalid');
    if (handoff === 'arrival' && anchor > opposite.date)
      throw new BoardingError('reversedDates');
  }
  try {
    if (time) localInstant(anchor, time);
    if (opposite?.time) localInstant(opposite.date, opposite.time);
  } catch {
    throw new BoardingError('invalidTime');
  }
  const search = handoffSearch({
    handoff,
    date: anchor,
    time,
    otherDate: opposite?.date ?? '',
    otherTime: opposite?.time ?? '',
    now,
  })!;
  const projection = await readHandoffDays(
    db,
    [...new Set([anchor, ...search.days])],
    handoff,
  );
  const requested = projection[anchor];
  function result(slot: ReturnType<typeof nextHandoffSlot>) {
    return {
      timeZone: hotelZone,
      handoff,
      requested: {
        date: anchor,
        ...requested,
        ...(time && { time, timeStatus: handoffTime(requested, time) }),
      },
      slot,
      stayRestrictionsChecked: !!(slot && opposite),
      capacityChecked: false,
    };
  }

  for (const day of search.days) {
    const slot = nextHandoffSlot(projection, { ...search, days: [day] });
    if (!slot) continue;
    if (opposite) {
      const [arrival, pickup] =
        handoff === 'arrival' ? [slot, opposite] : [opposite, slot];
      const stay = {
        startDate: arrival.date,
        sHour: arrival.time ?? '',
        endDate: pickup.date,
        eHour: pickup.time ?? '',
      };
      if (dateError(stay, hotelDay(now))) continue;
      try {
        await db.runTransaction(async (tx) => {
          await enforceDates(tx, db, stay);
          await enforceHandoffHours(tx, db, stay);
        });
      } catch (error) {
        if (
          error instanceof BoardingError &&
          ['restricted', 'arrivalOutsideHours', 'pickupOutsideHours'].includes(
            error.code,
          )
        )
          continue;
        throw error;
      }
    }
    return result(slot);
  }
  return result(null);
}
