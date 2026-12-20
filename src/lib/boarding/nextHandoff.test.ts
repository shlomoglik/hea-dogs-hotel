import { handoffDay, type HandoffMonth } from './handoffAvailability';
import type { IHours } from './hours';
import { handoffSearch, nextHandoffSlot } from './nextHandoff';

const regular = {
  start: '08:00',
  end: '10:00',
  handoff: 'both',
  kind: 'regular',
} as const;
const appointment = { ...regular, kind: 'appointment' } as const;
const now = new Date('2026-12-17T22:30:00Z'); // Friday in Jerusalem.
const search = (overrides: Partial<Parameters<typeof handoffSearch>[0]> = {}) =>
  handoffSearch({
    handoff: 'pickup',
    otherDate: '',
    otherTime: '',
    now,
    ...overrides,
  })!;

it('skips closures, appointments and unknowns, and uses a dated exception', () => {
  const input = search({
    date: '2026-12-19',
    otherDate: '2026-12-18',
    otherTime: '09:00',
  });
  const rules: IHours[] = [
    { day: 'sat', windows: [], revision: 1 },
    { day: 'sun', windows: [appointment], revision: 1 },
    { day: 'tue', windows: [], revision: 1 },
    {
      day: '2026-12-22',
      windows: [{ ...regular, start: '09:15' }],
      revision: 1,
    },
  ];
  const dates = Object.fromEntries(
    input.days.map((day) => [day, handoffDay(rules, day, 'pickup')]),
  );
  expect(nextHandoffSlot(dates, input)).toEqual({
    date: '2026-12-22',
    time: '09:15',
  });
  expect(nextHandoffSlot({}, input)).toBeNull();
  expect(input.days).toHaveLength(14);
});

it('keeps opposite handoffs ordered without supplying a missing opposite time', () => {
  const date = '2026-12-18';
  const dates: HandoffMonth = {
    [date]: { kind: 'windows', windows: [regular] },
  };
  expect(
    nextHandoffSlot(
      dates,
      search({ date, otherDate: date, otherTime: '08:30' }),
    ),
  ).toEqual({ date, time: '08:31' });
  expect(nextHandoffSlot(dates, search({ date, otherDate: date }))).toBeNull();
  expect(
    nextHandoffSlot(
      dates,
      search({ handoff: 'arrival', date, otherDate: date, otherTime: '08:00' }),
    ),
  ).toBeNull();
  expect(
    nextHandoffSlot(
      dates,
      search({ handoff: 'arrival', date: '2026-12-19', otherDate: date }),
    ),
  ).toBeNull();
});

it('skips an ambiguous closing boundary and starts at the next Jerusalem minute', () => {
  const date = '2026-12-18';
  const dates: HandoffMonth = {
    [date]: {
      kind: 'windows',
      windows: [{ ...appointment, start: '07:00', end: '08:00' }, regular],
    },
  };
  expect(nextHandoffSlot(dates, search())).toEqual({ date, time: '08:01' });
  expect(
    nextHandoffSlot(dates, search({ now: new Date('2026-12-18T06:30:30Z') })),
  ).toEqual({ date, time: '08:31' });
});

it('skips nonexistent local minutes and respects the search bound', () => {
  const date = '2026-03-27';
  const dates: HandoffMonth = {
    [date]: {
      kind: 'windows',
      windows: [{ ...regular, start: '01:30', end: '04:00' }],
    },
  };
  const input = search({
    date,
    time: '02:30',
    now: new Date('2026-03-26T10:00:00Z'),
  });
  expect(nextHandoffSlot(dates, input)).toEqual({ date, time: '03:00' });
  expect(nextHandoffSlot({ '2026-04-10': dates[date] }, input)).toBeNull();
});
