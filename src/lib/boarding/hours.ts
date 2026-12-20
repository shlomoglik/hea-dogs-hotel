import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { daySchema } from './calendar';
import { localInstant } from './dates';
import { revisionSchema } from './model';

export const weekdays = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
] as const;
type IWeekday = (typeof weekdays)[number];
export const isWeekday = (key: string): key is IWeekday =>
  weekdays.some((day) => day === key);
export const handoffs = ['both', 'arrival', 'pickup'] as const;
export const windowKinds = ['regular', 'appointment'] as const;
const windowSchema = z.strictObject({
  start: z.string().max(5),
  end: z.string().max(5),
  handoff: z.enum(handoffs),
  kind: z.enum(windowKinds),
});
export type IWindow = z.output<typeof windowSchema>;

type IIssue = {
  index: number;
  field: 'start' | 'end';
  message: 'hoursFormat' | 'hoursOrder' | 'hoursOverlap' | 'hoursDST';
};

const byTime = (a: IWindow, b: IWindow) => a.start.localeCompare(b.start);

// Use wall times for the weekly template. Only a concrete Israeli date
// can tell us whether a boundary falls in a DST gap or repeated hour.
export function hoursIssue(
  day: string,
  windows: IWindow[],
): IIssue | undefined {
  const ends = { arrival: '', pickup: '' };
  const ordered = windows
    .map((slot, index) => ({ slot, index }))
    .sort((a, b) => byTime(a.slot, b.slot));
  for (const { slot, index } of ordered) {
    for (const field of ['start', 'end'] as const) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot[field]))
        return { index, field, message: 'hoursFormat' };
      if (!isWeekday(day)) {
        try {
          localInstant(day, slot[field]);
        } catch {
          return { index, field, message: 'hoursDST' };
        }
      }
    }
    if (slot.end <= slot.start)
      return { index, field: 'end', message: 'hoursOrder' };
    for (const purpose of ['arrival', 'pickup'] as const) {
      if (slot.handoff !== 'both' && slot.handoff !== purpose) continue;
      if (slot.start < ends[purpose])
        return { index, field: 'start', message: 'hoursOverlap' };
      ends[purpose] = slot.end;
    }
  }
}

// An empty list means closed. A null list clears this rule but keeps its
// revision so a stale editor cannot overwrite a removal.
export const hoursSchema = z
  .strictObject({
    day: z.union([z.enum(weekdays), daySchema]),
    windows: z.array(windowSchema).nullable(),
    revision: revisionSchema,
  })
  .refine(({ day, windows }) => !windows || !hoursIssue(day, windows))
  .transform((rule) => ({
    ...rule,
    windows: rule.windows?.sort(byTime) ?? null,
  }));
export type IHours = z.output<typeof hoursSchema>;

export function weekdayForDate(date: string) {
  return weekdays[Temporal.PlainDate.from(daySchema.parse(date)).dayOfWeek % 7];
}

export function hoursForDate(rules: IHours[], date: string) {
  const weekday = weekdayForDate(date);
  const exception = rules.find((r) => r.day === date && r.windows !== null);
  const rule = exception ?? rules.find((r) => r.day === weekday);
  const windows = rule?.windows ?? null;
  return {
    exception: !!exception,
    windows,
    issue: windows && hoursIssue(date, windows),
  };
}
