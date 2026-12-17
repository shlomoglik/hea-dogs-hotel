import {
  affected,
  boardFor,
  bookedDogNights,
  dayList,
  dogCount,
  inRange,
  scheduleFor,
  searchBooking,
  shiftMonth,
} from './calendar';
import type { IBooking } from './model';

const stay = {
  startDate: '2026-02-02',
  endDate: '2026-02-04',
  sHour: '11:00',
  eHour: '15:00',
};
const booking = {
  ...stay,
  status: 'confirmed',
  ownerId: 'a',
  ownerName: 'Demo',
  phone: '050-000-0000',
  dogs: [
    { id: 'dog1', dogName: 'Maple' },
    { id: 'dog2', dogName: 'לולה' },
  ],
} as IBooking;

test('Inclusive overlap, contained search and upcoming arrivals use distinct boundaries', () => {
  expect(inRange(stay, '2026-02-04', '2026-02-05', 'overlap', '')).toBe(true);
  expect(inRange(stay, '2026-02-04', '2026-02-05', 'contained', '')).toBe(
    false,
  );
  expect(inRange(stay, '2026-02-02', '2026-02-04', 'contained', '')).toBe(true);
  expect(inRange(stay, '', '', 'upcoming', '2026-02-03')).toBe(false);
  expect(searchBooking(booking, 'maple')).toBe(true);
  expect(searchBooking(booking, 'לולה')).toBe(true);
  expect(searchBooking(booking, '0500000000')).toBe(true);
});
test('Date blocks distinguish arrivals, departures, nights and whole stays', () => {
  const day = stay.endDate;
  expect(affected(stay, { day, mode: 'arrivalsOnly' })).toBe(false);
  expect(affected(stay, { day, mode: 'departuresOnly' })).toBe(true);
  expect(affected(stay, { day, mode: 'noOvernight' })).toBe(false);
  expect(affected(stay, { day, mode: 'closed' })).toBe(true);
  expect(affected(stay, { day, mode: 'clear' })).toBe(false);
  expect(affected(stay, { day: '2026-02-03', mode: 'review' })).toBe(true);
});
test('Calendar includes approved stays, distinct dogs and separate operational alerts', () => {
  const items: IBooking[] = [
    booking,
    { ...booking, status: 'declined' },
    { ...booking, status: 'send_for_confirmation' },
    { ...booking, ownerId: 'b', status: 'checked_in' },
  ];
  const before = scheduleFor(items, stay.startDate);
  expect(before.stays).toHaveLength(2);
  expect(before.arrivals).toHaveLength(2);
  expect(dogCount(before.nights)).toBe(4);
  expect(dogCount([booking, booking])).toBe(2);
  const last = scheduleFor(items, stay.endDate);
  expect(last.departures).toHaveLength(2);
  expect(last.nights).toHaveLength(0);
  const board = boardFor(items, '2026-02-05', []);
  expect(board.alerts).toHaveLength(3);
  expect(board.current).toHaveLength(1);
  expect(board.pending).toHaveLength(1);
});
test('Reports clip the date range and count one bed per dog even on overlapping bookings', () => {
  const extra: IBooking = {
    ...booking,
    startDate: '2026-02-03',
    endDate: '2026-02-05',
  };
  const records: IBooking[] = [
    extra,
    booking,
    { ...booking, ownerId: 'b' },
    { ...extra, ownerId: 'c', status: 'declined' },
  ];
  expect(bookedDogNights(records, '2026-02-02', '2026-02-05')).toBe(10);
  expect(bookedDogNights(records, '2026-02-03', '2026-02-03')).toBe(4);
  expect(bookedDogNights(records, '2026-02-04', '2026-02-04')).toBe(2);
  expect(bookedDogNights(records, '2026-02-05', '2026-02-05')).toBe(0);
});
test('Archived stays remain searchable without triggering new work', () => {
  const bookings: IBooking[] = [
    { ...booking, archived: true },
    { ...booking, archived: true, status: 'send_for_confirmation' },
  ];
  expect(scheduleFor(bookings, stay.startDate).arrivals).toHaveLength(1);
  expect(boardFor(bookings, '2030-01-01', [])).toMatchObject({
    pending: [],
    current: [],
    alerts: [],
  });
});
test('Sunday-based calendar navigates month ends and leap years', () => {
  expect(dayList('2026-02-04').offset).toBe(0);
  expect(dayList('2024-02-10').days).toHaveLength(29);
  expect(shiftMonth('2024-01-31', 1)).toBe('2024-02-29');
});

test('Same-day stays have an arrival and departure but no overnight beds', () => {
  const day = stay.startDate;
  const visit = { ...booking, endDate: day };
  const board = boardFor([visit], day, [{ day, mode: 'noOvernight' }]);
  expect(board).toMatchObject({
    arrivals: [visit],
    departures: [visit],
    stays: [visit],
    current: [],
    nights: [],
    alerts: [],
  });
  expect(bookedDogNights([visit], day, day)).toBe(0);
  expect(affected(visit, { day, mode: 'arrivalsOnly' })).toBe(true);
  expect(affected(visit, { day, mode: 'departuresOnly' })).toBe(true);
  expect(affected(visit, { day, mode: 'review' })).toBe(true);
});

test('Actual check-ins and flagged or late stays remain distinct from expected occupancy', () => {
  const day = stay.endDate;
  const late = {
    ...booking,
    status: 'checked_in' as const,
    endDate: '2026-02-03',
    id: 'late',
  };
  const due = { ...booking, status: 'checked_in' as const, id: 'due' };
  const other = {
    ...booking,
    ownerId: 'b',
    id: 'arriving',
    startDate: day,
    endDate: '2026-02-05',
  };
  const closed: IBooking[] = (['declined', 'canceled', 'draft'] as const).map(
    (status) => ({ ...booking, status }),
  );
  const pending = {
    ...other,
    id: 'pending',
    status: 'send_for_confirmation' as const,
  };
  const board = boardFor([due, late, other, pending, ...closed], day, [
    { day, mode: 'arrivalsOnly' },
  ]);
  expect(board.current).toEqual([late, due]);
  expect(dogCount(board.current)).toBe(2);
  expect(board.alerts).toEqual([late, other, pending]);
  expect(board.arrivals).toEqual([other]);
  expect(board.departures).toEqual([due]);
  expect(board.nights).toEqual([other]);
  expect(board.pending).toEqual([pending]);
  expect(board.stays).toEqual([due, other]);
});
