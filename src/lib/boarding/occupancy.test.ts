import { occupancyFor } from './occupancy';
import type { IBooking } from './model';
import { moveDay } from './dates';

const day = '2026-12-31',
  next = moveDay(day, 1),
  prior = moveDay(day, -1);
function stay(
  ownerId: string,
  count: number,
  values: Partial<IBooking> = {},
): IBooking {
  return {
    ownerId,
    id: ownerId,
    startDate: day,
    endDate: day,
    sHour: '09:00',
    eHour: '17:00',
    dogs: Array.from({ length: count }, (_, i) => ({ id: String(i) })),
    status: 'confirmed',
    history: [],
    ...values,
  } as IBooking;
}
const project = (items: IBooking[]) => occupancyFor(items, day, day);
test('Seven continuing, three pickups and two visits across New Year', () => {
  const continuing = stay('a', 7, {
    startDate: prior,
    endDate: next,
    status: 'checked_in',
  });
  const pickup = stay('b', 3, {
    startDate: prior,
    eHour: '12:00',
    status: 'checked_in',
  });
  const visit = stay('c', 2, { status: 'checked_in' });
  expect(project([continuing, pickup, visit])).toMatchObject({
    daytime: 12,
    peak: 12,
    overnight: 7,
    current: 12,
  });
  expect(
    project([continuing, { ...pickup, status: 'done' }, visit]).current,
  ).toBe(9);
  expect(
    project([
      continuing,
      { ...pickup, status: 'done' },
      { ...visit, status: 'done' },
    ]).current,
  ).toBe(7);
});
test('Half-open handoffs, owner-scoped identity and nested overlaps', () => {
  const a = stay('a', 1, { sHour: '08:00', eHour: '10:00' });
  const b = stay('b', 1, { sHour: '10:00', eHour: '12:00' });
  expect(project([a, b])).toMatchObject({ daytime: 2, peak: 1, overnight: 0 });
  expect(
    project([
      a,
      b,
      stay('a', 1),
      stay('a', 1, { sHour: '10:30', eHour: '11:00' }),
    ]),
  ).toMatchObject({ daytime: 2, peak: 2 });
});
test('No pending holds or inactive load. Missing times matter only at clipped boundaries', () => {
  const request = stay('a', 3, { status: 'send_for_confirmation' });
  expect(project([request])).toMatchObject({
    pendingDogs: 3,
    pendingBookings: 1,
    daytime: 0,
    peak: 0,
  });
  expect(project([{ ...request, status: 'confirmed' }])).toMatchObject({
    pendingDogs: 0,
    peak: 3,
  });
  expect(
    project([
      { ...request, status: 'declined' },
      { ...request, status: 'draft' },
      { ...request, status: 'canceled' },
      stay('b', 1, { archived: true }),
    ]),
  ).toMatchObject({ pendingBookings: 0, daytime: 0 });
  const unknown = stay('b', 1, { sHour: '', eHour: '', endDate: next });
  expect(project([unknown])).toMatchObject({
    daytime: 1,
    peak: null,
    overnight: 1,
  });
  expect(project([{ ...unknown, startDate: prior }]).peak).toBe(1);
  expect(
    occupancyFor([{ ...unknown, status: 'done' }], next, day).daytime,
  ).toBe(0);
});
test('History clips actual instants, keeps unknown history separate and excludes a midnight pickup from daytime', () => {
  const done = stay('a', 2, {
    archived: true,
    status: 'done',
    history: [
      { status: 'checked_in', at: '2026-12-30T20:00:00Z' },
      { status: 'done', at: '2026-12-30T22:00:00Z' },
    ],
  });
  expect(occupancyFor([done], prior, next)).toMatchObject({
    daytime: 2,
    peak: 2,
    overnight: 2,
  });
  expect(occupancyFor([done], day, next)).toMatchObject({
    daytime: 0,
    peak: 0,
    overnight: 0,
  });
  expect(occupancyFor([{ ...done, history: [] }], day, next)).toMatchObject({
    daytime: null,
    peak: null,
    unknown: 1,
  });
});
test.each([
  ['2026-03-27', '02:15'],
  ['2026-10-25', '01:30'],
])('Never invent a DST instant %s', (date, sHour) => {
  expect(
    occupancyFor(
      [stay('a', 1, { startDate: date, endDate: date, sHour })],
      date,
      date,
    ).peak,
  ).toBeNull();
});
