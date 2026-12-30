import { dogCount, dogKey, operationsFor, recordedStay } from './calendar';
import { dateError, localInstant, moveDay, overnight } from './dates';
import type { IBooking } from './model';

type Event = { at: bigint; dog: string; change: 1 | -1 };

// Sweep only actual boundaries. Reference counts merge duplicate intervals for
// one owner/dog, including partial overlaps and nested bookings.
function peak(items: IBooking[], day: string, historical: boolean) {
  const from = localInstant(day, '00:00').epochNanoseconds;
  const until = localInstant(moveDay(day, 1), '00:00').epochNanoseconds;
  const events: Event[] = [];
  for (const b of items) {
    let start = from,
      end = until;
    if (historical) {
      const stay = recordedStay(b);
      if (!stay) return null;
      start = stay.start.epochNanoseconds;
      end = stay.end?.epochNanoseconds ?? until;
    } else {
      if (dateError(b)) return null;
      if (b.startDate === day) {
        if (!b.sHour) return null;
        start = localInstant(day, b.sHour).epochNanoseconds;
      }
      if (b.endDate === day) {
        if (!b.eHour) return null;
        end = localInstant(day, b.eHour).epochNanoseconds;
      }
    }
    if (start < from) start = from;
    if (end > until) end = until;
    if (start >= end) continue;
    for (const d of b.dogs) {
      const dog = dogKey(b.ownerId, d);
      events.push({ at: start, dog, change: 1 }, { at: end, dog, change: -1 });
    }
  }
  // Departures precede arrivals at the same instant.
  events.sort((a, b) =>
    a.at === b.at ? a.change - b.change : a.at < b.at ? -1 : 1,
  );
  const active = new Map<string, number>();
  let maximum = 0;
  for (const { dog, change } of events) {
    const count = (active.get(dog) ?? 0) + change;
    if (count) active.set(dog, count);
    else active.delete(dog);
    maximum = Math.max(maximum, active.size);
  }
  return maximum;
}

export function occupancyFor(items: IBooking[], day: string, today: string) {
  const view = operationsFor(items, today)(day);
  const historical = view.mode === 'recorded';
  const source = historical ? view.actual : view.stays;
  const unavailable =
    historical && view.unknown.length > 0 && source.length === 0;
  return {
    mode: view.mode,
    daytime: unavailable ? null : dogCount(source),
    peak: unavailable ? null : peak(source, day, historical),
    overnight: unavailable
      ? null
      : dogCount(
          historical ? view.nights : source.filter((b) => overnight(b, day)),
        ),
    current: view.mode === 'live' ? dogCount(view.current) : null,
    pendingBookings: view.pending.length,
    pendingDogs: dogCount(view.pending),
    unknown: view.unknown.length,
  };
}
