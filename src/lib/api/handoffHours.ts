import { dateError, type IStay } from '../boarding/dates';
import { type IHours } from '../boarding/hours';
import { handoffDay, handoffTime } from '../boarding/handoffAvailability';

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
    arrival: handoffTime(
      handoffDay(rules, stay.startDate, 'arrival'),
      stay.sHour,
    ),
    pickup: handoffTime(handoffDay(rules, stay.endDate, 'pickup'), stay.eHour),
  } as const;
}
