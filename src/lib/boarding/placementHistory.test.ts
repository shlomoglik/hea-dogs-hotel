import { overlap, type IInterval } from './placementHistory';

const a: IInterval = {
  intervalId: 'one',
  dogName: 'Mika',
  ownerId: 'o',
  dogId: 'd',
  bookingId: 's',
  kennelId: 'room',
  label: '1B',
  size: 'L',
  start: 1,
  end: 5,
};
const b: IInterval = {
  ...a,
  intervalId: 'two',
  ownerId: 'other',
  dogName: 'Leo',
  label: 'Renamed',
  start: 3,
  end: 8,
};
test('same stable kennel, different owners with locally equal dog IDs, positive intersection', () => {
  expect(overlap(a, b, 10)).toEqual({
    intervalId: 'two',
    dogName: 'Leo',
    start: 3,
    end: 5,
  });
  expect(overlap({ ...a, end: null }, b, 10)).toMatchObject({
    start: 3,
    end: 8,
  });
  expect(overlap({ ...a, end: null }, { ...b, end: null }, 10)).toMatchObject({
    start: 3,
    end: null,
  });
});
test.each([
  { start: 5 },
  { start: 6 },
  { start: 4, end: 4 },
  { start: 7, end: 2 },
  { kennelId: 'different', label: a.label },
  { ownerId: a.ownerId, bookingId: 'other' },
])('excludes zero time, other kennels and self %j', (change) => {
  expect(overlap(a, { ...b, ...change }, 10)).toBeUndefined();
});
test('open intervals cannot overlap beyond the read timestamp', () => {
  expect(overlap({ ...a, end: null }, { ...b, end: null }, 3)).toBeUndefined();
});
