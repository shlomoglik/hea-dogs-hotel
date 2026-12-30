import {
  serviceFor,
  dateError,
  displayDay,
  hotelDay,
  localInstant,
  moveDay,
  overlaps,
  overnight,
} from './dates';
import { requestSchema, transitions } from './model';

const stay = {
  startDate: '2026-03-27',
  endDate: '2026-03-29',
  sHour: '09:00',
  eHour: '14:00',
};

test('Judges dates as Jerusalem dates, independently of server or browser time zone', () => {
  expect(hotelDay(new Date('2026-06-01T21:05:00Z'))).toBe('2026-06-02');
  expect(hotelDay(new Date('2026-12-01T21:05:00Z'))).toBe('2026-12-01');
  expect(localInstant('2026-06-02', '09:00').toString()).toBe(
    '2026-06-02T06:00:00Z',
  );
  expect(moveDay('2024-02-28', 1)).toBe('2024-02-29');
  expect(displayDay('2026-08-10', 'he')).not.toBe(
    displayDay('2026-08-10', 'en'),
  );
});
test('Both endpoints are searchable, only nights count for occupancy', () => {
  expect(overlaps(stay, '2026-03-29', '2026-03-30')).toBe(true);
  expect(overlaps(stay, '2026-03-26', '2026-03-27')).toBe(true);
  expect(overlaps(stay, '2026-03-30', '2026-03-30')).toBe(false);
  expect(overnight(stay, '2026-03-29')).toBe(false);
  expect(overnight(stay, '2026-03-27')).toBe(true);
});
test('Rejects invalid, reversed, past, DST-skipped and DST-repeated times', () => {
  expect(dateError(stay)).toBeNull();
  expect(dateError({ ...stay, startDate: '2026-02-29' })).toBe('invalidDate');
  expect(dateError({ ...stay, endDate: '2026-03-26' })).toBe('reversedDates');
  expect(dateError(stay, '2026-03-28')).toBe('pastDate');
  expect(dateError({ ...stay, sHour: '24:00' })).toBe('invalidTime');
  expect(dateError({ ...stay, sHour: '02:15' })).toBe('invalidTime');
  expect(dateError({ ...stay, endDate: '2026-10-25', eHour: '01:30' })).toBe(
    'invalidTime',
  );
  expect(dateError({ ...stay, endDate: stay.startDate, eHour: '' })).toBe(
    'sameDayTimes',
  );
  expect(dateError({ ...stay, endDate: stay.startDate, eHour: '08:00' })).toBe(
    'sameDayTimes',
  );
  expect(dateError({ ...stay, endDate: stay.startDate })).toBeNull();
});
test('Only a pending request may be approved by staff', () => {
  expect(transitions('draft', 'customer')).toEqual(['send_for_confirmation']);
  expect(transitions('send_for_confirmation', 'customer')).toEqual([]);
  expect(transitions('send_for_confirmation', 'staff')).toContain('confirmed');
  expect(transitions('draft', 'admin')).toEqual([]);
  expect(transitions('done', 'staff')).toEqual([]);
});
test('Requests retain leading zeros and original notes. No user supplied owner or approval', () => {
  const input = {
    ...stay,
    ownerName: 'Test',
    phone: '0500000000',
    identityNumber: '0012',
    dogIds: ['demo'],
    status: 'send_for_confirmation',
    notes: '  אוכל\nFood  ',
  };
  expect(requestSchema.parse(input)).toEqual(input);
  for (const bad of [
    { dogIds: [] },
    { dogIds: ['demo', 'demo'] },
    { ownerId: 'someone' },
    { dogIds: ['../other'] },
    { status: 'confirmed' },
  ]) {
    expect(requestSchema.safeParse({ ...input, ...bad }).success).toBe(false);
  }
});

test('Service comes from valid dates and times only, even for old drafts', () => {
  const visit = { ...stay, endDate: stay.startDate };
  expect(serviceFor(visit)).toBe('dayCare');
  expect(serviceFor({ ...stay, sHour: '', eHour: '' })).toBe('boarding');
  for (const sHour of ['', '14:00', '15:00', '02:15', 'bad'])
    expect(serviceFor({ ...visit, sHour })).toBe('unknownService');
  expect(serviceFor({ ...stay, endDate: 'invalid' })).toBe('unknownService');
});
