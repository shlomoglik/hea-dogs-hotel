import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import {
  serviceFor,
  hotelZone,
  overnight,
  overlaps,
  type IStay,
} from './dates';
import {
  revisionSchema,
  type IBooking,
  type IDog,
  type IStatus,
} from './model';

export const daySchema = z.iso
  .date()
  .refine((value) => !value.startsWith('0000'));
export const restrictionModes = [
  'review',
  'arrivalsOnly',
  'departuresOnly',
  'noOvernight',
  'closed',
] as const;
export const restrictionSchema = z.strictObject({
  day: daySchema,
  mode: z.enum([...restrictionModes, 'clear']),
  reason: z.string().max(500),
  revision: revisionSchema,
});
export type IRestriction = z.output<typeof restrictionSchema>;
export type IFlag = Pick<IRestriction, 'mode' | 'day'>;
export function affected(stay: IStay, flag: IFlag) {
  switch (flag.mode) {
    case 'arrivalsOnly':
      return stay.startDate === flag.day;
    case 'departuresOnly':
      return stay.endDate === flag.day;
    case 'noOvernight':
      return overnight(stay, flag.day);
    case 'clear':
      return false;
    default:
      return overlaps(stay, flag.day, flag.day);
  }
}

export type IRangeFilter = 'overlap' | 'contained' | 'upcoming';
export function inRange(
  stay: IStay,
  from: string,
  through: string,
  mode: IRangeFilter,
  today: string,
) {
  if (mode === 'upcoming') return stay.startDate >= today;
  if (mode === 'contained')
    return (
      (!from || stay.startDate >= from) && (!through || stay.endDate <= through)
    );
  return (
    (!from || stay.endDate >= from) && (!through || stay.startDate <= through)
  );
}

export function searchTerms(query: string, fields: string[]) {
  const key = query.trim().toLocaleLowerCase();
  if (!key) return true;
  return fields.some((value) => {
    const clean = value?.toLocaleLowerCase() ?? '';
    if (clean.includes(key)) return true;
    return (
      /^[+\s\d()-]+$/.test(key) &&
      /\d/.test(key) &&
      clean.replace(/\D/g, '').includes(key.replace(/\D/g, ''))
    );
  });
}

export function searchBooking(booking: IBooking, query: string) {
  return searchTerms(query, [
    booking.ownerName,
    booking.phone,
    booking.email,
    ...booking.dogs.flatMap((d) => [d.dogName, d.dogBread]),
  ]);
}

export const scheduled = (booking: IBooking) =>
  ['confirmed', 'checked_in', 'done'].includes(booking.status);
export const bookingKey = (booking: IBooking) =>
  booking.ownerId + '/' + booking.id;
export const dogKey = (ownerId: string, dog: IDog) => ownerId + '/' + dog.id;
export function dogCount(bookings: IBooking[]) {
  return new Set(
    bookings.flatMap((b) => b.dogs.map((d) => dogKey(b.ownerId, d))),
  ).size;
}
export function byArrival(a: IBooking, b: IBooking) {
  return (
    (a.startDate + a.sHour).localeCompare(b.startDate + b.sHour) ||
    bookingKey(a).localeCompare(bookingKey(b))
  );
}
// A second booking for one dog must not consume a second bed. Merge its
// overnight intervals, clipped to the inclusive reporting window.
export function bookedDogNights(
  items: IBooking[],
  from: string,
  through: string,
) {
  const seenThrough = new Map<string, string>();
  const limit = Temporal.PlainDate.from(through).add({ days: 1 });
  let total = 0;
  const bookings = items
    .filter((b) => scheduled(b) && overlaps(b, from, through))
    .sort(byArrival);
  for (const booking of bookings) {
    const end =
      booking.endDate > through
        ? limit
        : Temporal.PlainDate.from(booking.endDate);
    for (const dog of booking.dogs) {
      const key = dogKey(booking.ownerId, dog);
      const previous = seenThrough.get(key) ?? from;
      const start = Temporal.PlainDate.from(
        previous > booking.startDate ? previous : booking.startDate,
      );
      if (Temporal.PlainDate.compare(end, start) <= 0) continue;
      total += start.until(end).days;
      seenThrough.set(key, end.toString());
    }
  }
  return total;
}
export function dayList(date: string) {
  const first = Temporal.PlainDate.from(date).with({ day: 1 });
  // Israeli weeks start on Sunday. Empty leading cells belong to the previous month.
  return {
    offset: first.dayOfWeek % 7,
    days: Array.from({ length: first.daysInMonth }, (_, index) =>
      first.add({ days: index }).toString(),
    ),
  };
}
export function shiftMonth(date: string, months: number) {
  return Temporal.PlainDate.from(date).add({ months }).toString();
}

export function scheduleFor(items: IBooking[], day: string) {
  const stays = items.filter((b) => scheduled(b) && overlaps(b, day, day));
  const arrivals = stays.filter((b) => b.startDate === day).sort(byArrival);
  const departures = stays
    .filter((b) => b.endDate === day)
    .sort((a, b) => a.eHour.localeCompare(b.eHour));
  const nights = stays.filter((b) => overnight(b, day));
  return { stays, arrivals, departures, nights };
}
export const moves: Partial<Record<IStatus, 'checkIn' | 'checkOut'>> = {
  confirmed: 'checkIn',
  checked_in: 'checkOut',
};
// Only recorded movements can establish a historical interval. Imported
// snapshots with no transitions are still available to planned reports.
export function recordedStay(b: IBooking) {
  if (!Array.isArray(b.history)) return;
  try {
    const events = b.history.filter(
      (e) => e.status === 'checked_in' || e.status === 'done',
    );
    const open = b.status === 'checked_in' && !b.archived;
    if (
      (!open && b.status !== 'done') ||
      events.length !== (open ? 1 : 2) ||
      events[0].status !== 'checked_in' ||
      (!open && events[1].status !== 'done')
    )
      return;
    const start = Temporal.Instant.from(events[0].at);
    const end = open ? undefined : Temporal.Instant.from(events[1].at);
    if (end && Temporal.Instant.compare(start, end) >= 0) return;
    return {
      start,
      end,
      arrival: start.toZonedDateTimeISO(hotelZone).toPlainDate().toString(),
      departure: end?.toZonedDateTimeISO(hotelZone).toPlainDate().toString(),
    };
  } catch {
    return;
  }
}

// Compile once per booking snapshot, then reuse for every day in the grid.
export function operationsFor(items: IBooking[], today: string) {
  const visits = new Set(
    items.filter(
      (b) => b.startDate === b.endDate && serviceFor(b) === 'dayCare',
    ),
  );
  const active = items.filter((b) => !b.archived);
  const approved = active.filter(
    (b) => b.status === 'confirmed' || b.status === 'checked_in',
  );
  const requests = active
    .filter((b) => b.status === 'send_for_confirmation')
    .sort(byArrival);
  const history = items
    .filter(scheduled)
    .map((b) => ({ booking: b, stay: recordedStay(b) }));
  const present = approved
    .filter((b) => b.status === 'checked_in')
    .sort((a, b) => a.endDate.localeCompare(b.endDate));
  return (day: string) => {
    const mode: 'live' | 'forecast' | 'recorded' =
      day === today ? 'live' : day > today ? 'forecast' : 'recorded';
    const pending = requests.filter((b) => overlaps(b, day, day));
    const current = mode === 'live' ? present : [];
    const stays = approved.filter((b) => overlaps(b, day, day));
    const unknown: IBooking[] = [];
    const arrivals: IBooking[] = [],
      departures: IBooking[] = [],
      nights: IBooking[] = [],
      actual: IBooking[] = [];
    if (mode === 'recorded') {
      for (const { booking: b, stay } of history) {
        if (!stay) {
          if (overlaps(b, day, day)) unknown.push(b);
          continue;
        }
        if (stay.arrival === day) arrivals.push(b);
        if (stay.departure === day) departures.push(b);
        if (stay.arrival <= day && (!stay.departure || stay.departure > day))
          nights.push(b);
        if (
          stay.arrival <= day &&
          (!stay.departure ||
            stay.departure > day ||
            (stay.departure === day &&
              stay.end
                ?.toZonedDateTimeISO(hotelZone)
                .toPlainTime()
                .toString() !== '00:00:00'))
        )
          actual.push(b);
      }
    } else if (mode === 'forecast') {
      for (const b of stays) {
        if (b.startDate === day) arrivals.push(b);
        if (b.endDate === day) departures.push(b);
        if (overnight(b, day)) nights.push(b);
      }
    } else {
      arrivals.push(
        ...approved.filter(
          (b) => b.status === 'confirmed' && b.startDate <= day,
        ),
      );
      departures.push(...current.filter((b) => b.endDate <= day));
      nights.push(...current.filter((b) => overnight(b, day)));
    }
    arrivals.sort(byArrival);
    departures.sort((a, b) =>
      (a.endDate + a.eHour).localeCompare(b.endDate + b.eHour),
    );
    const dayCare = (
      mode === 'live' ? current : mode === 'forecast' ? stays : actual
    ).filter((b) => visits.has(b));
    return {
      dayCare,
      mode,
      stays,
      arrivals,
      departures,
      nights,
      current,
      pending,
      unknown,
      actual,
    };
  };
}
export function boardFor(items: IBooking[], today: string, flags: IFlag[]) {
  const { stays, arrivals, departures, nights, current } = operationsFor(
    items,
    today,
  )(today);
  const operational = items.filter((b) => !b.archived);
  const pending = operational
    .filter((b) => b.status === 'send_for_confirmation')
    .sort(byArrival);
  const live = operational.filter(
    (b) =>
      b.status === 'checked_in' ||
      b.status === 'confirmed' ||
      b.status === 'send_for_confirmation',
  );
  const alerts = live.filter(
    (b) =>
      (b.status === 'checked_in' ? b.endDate : b.startDate) < today ||
      flags.some((f) => affected(b, f)),
  );
  return { stays, arrivals, departures, nights, pending, current, alerts };
}

export function liveLabel<T extends string>(key: T) {
  return key === 'arrivals'
    ? 'awaitingArrival'
    : key === 'departures'
      ? 'awaitingDeparture'
      : key === 'nights'
        ? 'tonight'
        : key;
}
