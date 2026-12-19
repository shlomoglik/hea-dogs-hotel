import { dateError, type IStay } from '../boarding/dates';
import { hoursForDate, type IHours } from '../boarding/hours';

type HandoffHours =
  | 'regular'
  | 'appointment-required'
  | 'closed'
  | 'outside-hours'
  | 'unconfigured'
  | 'time-unspecified'
  | 'boundary-needs-policy'
  | 'schedule-needs-review';

function evaluateEndpoint(
  rules: IHours[],
  date: string,
  time: string,
  handoff: 'arrival' | 'pickup',
): HandoffHours {
  const { windows, issue } = hoursForDate(rules, date);
  if (windows === null) return 'unconfigured';
  if (windows.length === 0) return 'closed';

  const applicable = windows.filter(
    (window) => window.handoff === handoff || window.handoff === 'both',
  );
  if (applicable.length === 0) return 'outside-hours';
  if (issue) return 'schedule-needs-review';
  if (!time) return 'time-unspecified';

  const current = applicable.find(
    ({ start, end }) => start <= time && time < end,
  );
  const closing = applicable.find(({ end }) => end === time);
  // The start minute belongs to its window. At a closing minute, eligibility
  // or a change of kind still needs a policy decision. Equally classified
  // adjoining windows have no change in availability at their shared minute.
  if (closing && closing.kind !== current?.kind) return 'boundary-needs-policy';
  if (!current) return 'outside-hours';
  return current.kind === 'regular' ? 'regular' : 'appointment-required';
}

/**
 * Classify a booking's two handoffs from validated opening-hours rules.
 * Dates and minute-precision wall times are already in Asia/Jerusalem.
 * The result contains codes only and carries no approval or denial decision.
 * Existing date flags and occupancy are evaluated separately by callers.
 */
export function evaluateHandoffHours(rules: IHours[], stay: IStay) {
  const error = dateError(stay);
  if (error) return { kind: 'invalid-stay', error } as const;

  return {
    kind: 'evaluated',
    arrival: evaluateEndpoint(rules, stay.startDate, stay.sHour, 'arrival'),
    pickup: evaluateEndpoint(rules, stay.endDate, stay.eHour, 'pickup'),
  } as const;
}
