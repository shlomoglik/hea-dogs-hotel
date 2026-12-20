import { Temporal } from '@js-temporal/polyfill';
import { hotelDay, hotelZone, localInstant, moveDay } from './dates';
import { calendarDate, clockTime } from './formDates';
import {
  handoffTime,
  type Handoff,
  type HandoffMonth,
} from './handoffAvailability';

export const handoffLookaheadDays = 14;
export type HandoffSlot = { date: string; time: string };
type Search = {
  handoff: Handoff;
  date?: string;
  time?: string;
  otherDate: string;
  otherTime: string;
  now: Date;
};

export function handoffSearch({
  handoff,
  date,
  time,
  otherDate,
  otherTime,
  now,
}: Search) {
  const firstDay = date ? calendarDate(date) : hotelDay(now);
  const oppositeDay = otherDate ? calendarDate(otherDate) : null;
  const firstTime = time ? clockTime(time) : null;
  const oppositeTime = otherTime ? clockTime(otherTime) : null;
  if (
    !firstDay ||
    (otherDate && !oppositeDay) ||
    (time && !firstTime) ||
    (otherTime && !oppositeTime)
  )
    return null;

  const instant = Temporal.Instant.fromEpochMilliseconds(now.getTime());
  const earliest = instant
    .round({ smallestUnit: 'minute', roundingMode: 'ceil' })
    .toZonedDateTimeISO(hotelZone);
  let start = [firstDay, earliest.toPlainDate().toString()].sort().at(-1)!;
  if (handoff === 'pickup' && oppositeDay && start < oppositeDay)
    start = oppositeDay;
  const days: string[] = [];
  for (let i = 0; i < handoffLookaheadDays; i++) {
    const day = moveDay(start, i);
    if (
      !calendarDate(day) ||
      (handoff === 'arrival' && oppositeDay && day > oppositeDay)
    )
      break;
    if (day !== oppositeDay || oppositeTime) days.push(day);
  }
  return {
    days,
    firstDay,
    firstTime,
    oppositeDay,
    oppositeTime,
    handoff,
    instant,
    earliestDay: earliest.toPlainDate().toString(),
    earliestTime: earliest.toPlainTime().toString({ smallestUnit: 'minute' }),
  };
}

const minute = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeAt = (minute: number) =>
  String(Math.floor(minute / 60)).padStart(2, '0') +
  ':' +
  String(minute % 60).padStart(2, '0');

export function nextHandoffSlot(
  dates: HandoffMonth,
  search: NonNullable<ReturnType<typeof handoffSearch>>,
): HandoffSlot | null {
  const {
    days,
    firstDay,
    firstTime,
    oppositeDay,
    oppositeTime,
    handoff,
    earliestDay,
    earliestTime,
    instant,
  } = search;
  for (const date of days) {
    const day = dates[date];
    if (day?.kind !== 'windows') continue;
    let min = date === earliestDay ? minute(earliestTime) : 0;
    let max = 24 * 60;
    if (date === firstDay && firstTime) min = Math.max(min, minute(firstTime));
    if (date === oppositeDay && oppositeTime) {
      if (handoff === 'pickup') min = Math.max(min, minute(oppositeTime) + 1);
      else max = minute(oppositeTime);
    }
    const regular = day.windows
      .filter(({ kind }) => kind === 'regular')
      .sort((a, b) => a.start.localeCompare(b.start));
    for (const { start, end } of regular) {
      for (
        let candidate = Math.max(min, minute(start));
        candidate < Math.min(max, minute(end));
        candidate++
      ) {
        const time = timeAt(candidate);
        if (handoffTime(day, time) !== 'regular') continue;
        try {
          if (Temporal.Instant.compare(localInstant(date, time), instant) >= 0)
            return { date, time };
        } catch {
          // A missing or repeated Jerusalem minute cannot be suggested.
        }
      }
    }
  }
  return null;
}
