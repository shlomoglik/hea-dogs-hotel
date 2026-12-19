import {
  hoursForDate,
  hoursIssue,
  hoursSchema,
  weekdays,
  type IHours,
  type IWindow,
} from './hours';
import { hotelDay } from './dates';

const morning: IWindow = {
  start: '08:13',
  end: '11:27',
  handoff: 'both',
  kind: 'regular',
};
const booked: IWindow = {
  ...morning,
  start: '14:05',
  end: '16:30',
  kind: 'appointment',
};
const sunday: IHours = { day: 'sun', revision: 1, windows: [morning, booked] };
const date = '2026-06-07';

test('weekly hours start unset, preserve closed days, and follow Israeli civil days', () => {
  expect(hoursForDate([], date).windows).toBeNull();
  const day = hotelDay(new Date('2026-06-06T21:02:00Z'));
  expect(day).toBe(date);
  expect(hoursForDate([sunday], day).windows).toEqual([morning, booked]);
  expect(
    hoursForDate([{ ...sunday, day: 'sat', windows: [] }], '2026-06-06')
      .windows,
  ).toEqual([]);
  weekdays.forEach((key, index) => {
    const rule = { ...sunday, day: key };
    const when = '2026-06-' + String(index + 7).padStart(2, '0');
    expect(hoursForDate([rule], when).windows).toEqual(sunday.windows);
  });
});

test('dated hours replace the whole day, including closures, and clearing restores the week', () => {
  const holiday = { ...sunday, day: date, windows: [] };
  expect(hoursForDate([sunday, holiday], date)).toMatchObject({
    exception: true,
    windows: [],
  });
  expect(
    hoursForDate([sunday, { ...holiday, windows: [booked] }], date).windows,
  ).toEqual([booked]);
  expect(
    hoursForDate(
      [
        { ...sunday, windows: [] },
        { ...holiday, windows: [morning] },
      ],
      date,
    ).windows,
  ).toEqual([morning]);
  expect(
    hoursForDate([sunday, { ...holiday, windows: null }], date),
  ).toMatchObject({ exception: false, windows: sunday.windows });
  expect(hoursForDate([sunday, holiday], '2026-06-14').windows).toEqual(
    sunday.windows,
  );
  expect(hoursForDate([{ ...sunday, windows: null }], date).windows).toBeNull();
});

test('sorts by start, allows touching endpoints and independent arrivals and pickups', () => {
  expect(hoursSchema.parse({ ...sunday, windows: [booked, morning] })).toEqual(
    sunday,
  );
  const arrival = { ...morning, handoff: 'arrival' as const };
  const pickup = {
    ...morning,
    handoff: 'pickup' as const,
    kind: 'appointment' as const,
  };
  expect(hoursIssue('sun', [arrival, pickup])).toBeUndefined();
  expect(
    hoursIssue('sun', [morning, { ...booked, start: morning.end }]),
  ).toBeUndefined();
  expect(
    hoursIssue('sun', [{ ...morning, start: '00:00', end: '23:59' }]),
  ).toBeUndefined();
  expect(
    hoursIssue('sun', [arrival, pickup, { ...booked, start: '11:26' }]),
  ).toMatchObject({ message: 'hoursOverlap', index: 2 });
  expect(
    hoursIssue('sun', [{ ...booked, start: '10:00' }, morning]),
  ).toMatchObject({ message: 'hoursOverlap', index: 0 });
});

test.each([
  { day: '2026-02-29' },
  { day: '0000-01-01' },
  { day: 'Monday' },
  { day: 'sun/a' },
  { revision: -1 },
  { revision: 0.5 },
  { timezone: 'UTC' },
  { notes: 'unused' },
  { windows: [{ ...morning, kind: 'open' }] },
  { windows: [{ ...morning, handoff: 'all' }] },
  { windows: [{ ...morning, start: '9:00' }] },
  { windows: [{ ...morning, end: '24:00' }] },
  { windows: [{ ...morning, start: '09:60' }] },
  { windows: [{ ...morning, end: morning.start }] },
  { windows: [{ ...morning, end: '00:01' }] },
  { windows: [morning, morning] },
  { windows: [morning, { ...morning, kind: 'appointment' }] },
  { day: '2026-03-27', windows: [{ ...morning, start: '02:15' }] },
  {
    day: '2026-10-25',
    windows: [{ ...morning, start: '00:15', end: '01:30' }],
  },
])('rejects malformed or conflicting manager rule %#', (change) => {
  expect(hoursSchema.safeParse({ ...sunday, ...change }).success).toBe(false);
});

test('flags a weekly boundary in a Jerusalem clock change only for the affected date', () => {
  const friday = {
    ...sunday,
    day: 'fri',
    windows: [{ ...morning, start: '02:15' }],
  };
  expect(hoursSchema.safeParse(friday).success).toBe(true);
  expect(hoursForDate([friday], '2026-03-20').issue).toBeUndefined();
  expect(hoursForDate([friday], '2026-03-27').issue?.message).toBe('hoursDST');
  expect(
    hoursForDate([friday, { ...sunday, day: '2026-03-27' }], '2026-03-27')
      .issue,
  ).toBeUndefined();
});
