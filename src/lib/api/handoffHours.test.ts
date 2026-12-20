import { hotelDay } from '../boarding/dates';
import { hoursSchema, type IWindow } from '../boarding/hours';
import { evaluateHandoffHours } from './handoffHours';

const morning: IWindow = {
  start: '08:10',
  end: '10:45',
  handoff: 'both',
  kind: 'regular',
};
const appointment: IWindow = {
  start: '13:15',
  end: '15:20',
  handoff: 'both',
  kind: 'appointment',
};
const rule = (day: string, windows: IWindow[] | null) =>
  hoursSchema.parse({ day, windows, revision: 3 });

const stay = {
  startDate: '2026-06-12',
  endDate: '2026-06-14',
  sHour: '08:10',
  eHour: '13:50',
};
const weekly = [
  rule('fri', [morning]),
  rule('sat', []),
  rule('sun', [appointment]),
];

test('checks handoffs in Israeli civil time, allowing a stay across a closed day', () => {
  const date = hotelDay(new Date('2026-06-11T21:05:00Z'));
  expect(date).toBe(stay.startDate);
  expect(evaluateHandoffHours(weekly, { ...stay, startDate: date })).toEqual({
    kind: 'evaluated',
    arrival: 'regular',
    pickup: 'appointment-required',
  });
  expect(
    evaluateHandoffHours(weekly, { ...stay, endDate: '2026-06-13' }),
  ).toMatchObject({ arrival: 'regular', pickup: 'closed' });
});

test('dated overrides replace the whole rule and clearing falls back to weekly hours', () => {
  const atPickup = { ...stay, eHour: morning.start };
  const override = rule(stay.endDate, [{ ...morning, handoff: 'arrival' }]);
  expect(evaluateHandoffHours([...weekly, override], atPickup)).toMatchObject({
    pickup: 'outside-hours',
  });
  const pickup = { ...morning, handoff: 'pickup' } as const;
  for (const [windows, expected] of [
    [[pickup], 'regular'],
    [[], 'closed'],
    [null, 'outside-hours'],
  ] as const) {
    const dated = rule(stay.endDate, windows && [...windows]);
    expect(evaluateHandoffHours([...weekly, dated], atPickup)).toMatchObject({
      arrival: 'regular',
      pickup: expected,
    });
  }
  const reopen = rule('2026-06-13', [pickup]);
  expect(
    evaluateHandoffHours([...weekly, reopen], {
      ...atPickup,
      endDate: reopen.day,
    }),
  ).toMatchObject({ pickup: 'regular' });
});

test('arrival and pickup can have different classifications at the same wall times', () => {
  const day = rule('fri', [
    { ...morning, handoff: 'arrival' },
    { ...morning, handoff: 'pickup', kind: 'appointment' },
  ]);
  expect(
    evaluateHandoffHours([day], {
      ...stay,
      endDate: stay.startDate,
      eHour: '08:11',
    }),
  ).toEqual({
    kind: 'evaluated',
    arrival: 'regular',
    pickup: 'appointment-required',
  });
});

test.each([
  ['08:09', 'outside-hours'],
  ['08:10', 'regular'],
  ['10:44', 'regular'],
  ['10:45', 'boundary-needs-policy'],
  ['10:46', 'outside-hours'],
  ['13:14', 'outside-hours'],
  ['13:15', 'appointment-required'],
  ['15:19', 'appointment-required'],
  ['15:20', 'boundary-needs-policy'],
  ['15:21', 'outside-hours'],
])('classifies exact minute %s as %s', (sHour, arrival) => {
  expect(
    evaluateHandoffHours([rule('fri', [morning, appointment])], {
      ...stay,
      sHour,
    }),
  ).toMatchObject({ arrival });
});

test('distinguishes a change of kind from equally classified touching windows', () => {
  const next = { ...appointment, start: morning.end };
  const atJoin = { ...stay, sHour: morning.end };
  expect(
    evaluateHandoffHours([rule('fri', [morning, next])], atJoin),
  ).toMatchObject({ arrival: 'boundary-needs-policy' });
  expect(
    evaluateHandoffHours(
      [rule('fri', [morning, { ...next, kind: 'regular' }])],
      atJoin,
    ),
  ).toMatchObject({ arrival: 'regular' });
});

test('keeps an unspecified time separate from closure and missing configuration', () => {
  const blanks = { ...stay, sHour: '', eHour: '' };
  expect(evaluateHandoffHours(weekly, blanks)).toEqual({
    kind: 'evaluated',
    arrival: 'time-unspecified',
    pickup: 'time-unspecified',
  });
  expect(evaluateHandoffHours([], blanks)).toMatchObject({
    arrival: 'unconfigured',
    pickup: 'unconfigured',
  });
  expect(
    evaluateHandoffHours([rule('fri', null), rule('sun', [])], blanks),
  ).toMatchObject({ arrival: 'unconfigured', pickup: 'closed' });
});

test.each([
  [{ startDate: '2026-02-29' }, 'invalidDate'],
  [{ startDate: '2026-06-15' }, 'reversedDates'],
  [{ endDate: stay.startDate, eHour: '' }, 'sameDayTimes'],
  [{ endDate: stay.startDate, eHour: stay.sHour }, 'sameDayTimes'],
  [{ endDate: stay.startDate, eHour: '08:09' }, 'sameDayTimes'],
  [{ sHour: '8:10' }, 'invalidTime'],
  [{ startDate: '2026-03-27', sHour: '02:15' }, 'invalidTime'],
  [
    { startDate: '2026-10-25', sHour: '01:30', endDate: '2026-10-26' },
    'invalidTime',
  ],
])('retains existing date and time validation %#', (patch, error) => {
  expect(evaluateHandoffHours(weekly, { ...stay, ...patch })).toEqual({
    kind: 'invalid-stay',
    error,
  });
});

test('reports a weekly clock-change problem and lets a valid exception resolve it', () => {
  const affected = { ...stay, startDate: '2026-03-27' };
  const friday = rule('fri', [{ ...morning, start: '02:15' }]);
  expect(evaluateHandoffHours([friday], affected)).toMatchObject({
    arrival: 'schedule-needs-review',
    pickup: 'unconfigured',
  });
  expect(
    evaluateHandoffHours(
      [friday, rule(affected.startDate, [morning])],
      affected,
    ),
  ).toMatchObject({ arrival: 'regular', pickup: 'unconfigured' });
});
