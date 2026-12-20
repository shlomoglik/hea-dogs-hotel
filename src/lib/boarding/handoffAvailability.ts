import { hoursForDate, type IHours, type IWindow } from './hours';

export type Handoff = 'arrival' | 'pickup';
type Window = Pick<IWindow, 'start' | 'end' | 'kind'>;
type Unavailable = 'closed' | 'outside-hours';
export type HandoffDay =
  | { kind: 'windows'; windows: Window[] }
  | { kind: Unavailable | 'unconfigured' | 'schedule-needs-review' };

export type HandoffMonth = Record<string, HandoffDay>;

export function handoffDay(
  rules: IHours[],
  date: string,
  handoff: Handoff,
): HandoffDay {
  const { windows, issue } = hoursForDate(rules, date);
  if (windows === null) return { kind: 'unconfigured' };
  if (windows.length === 0) return { kind: 'closed' };
  const applicable = windows.filter(
    (window) => window.handoff === handoff || window.handoff === 'both',
  );
  if (!applicable.length) return { kind: 'outside-hours' };
  if (issue) return { kind: 'schedule-needs-review' };
  return {
    kind: 'windows',
    windows: applicable.map(({ start, end, kind }) => ({ start, end, kind })),
  };
}

export function handoffTime(day: HandoffDay, time: string) {
  if (day.kind !== 'windows') return day.kind;
  if (!time) return 'time-unspecified';
  const current = day.windows.find(
    ({ start, end }) => start <= time && time < end,
  );
  const closing = day.windows.find(({ end }) => end === time);
  // A closing minute is unresolved unless an adjoining window keeps its kind.
  if (closing && closing.kind !== current?.kind) return 'boundary-needs-policy';
  if (!current) return 'outside-hours';
  return current.kind === 'regular' ? 'regular' : 'appointment-required';
}

export function unavailable(kind?: string): kind is Unavailable {
  return kind === 'closed' || kind === 'outside-hours';
}
