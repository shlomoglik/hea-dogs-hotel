import { calendarDate, clockTime, errorField, stayValues } from './formDates';
import { dateError } from './dates';

test('both languages accept local day-first dates and preserve ISO dates without time-zone conversion', () => {
  expect(calendarDate('4/5/2032')).toBe('2032-05-04');
  expect(calendarDate('2032-05-04')).toBe('2032-05-04');
  expect(calendarDate('29/02/2032')).toBe('2032-02-29');
  for (const invalid of [
    '04/05',
    '29/02/2031',
    '2032-02-30',
    '1/1/0000',
    '2032-05-04T03:00',
  ])
    expect(calendarDate(invalid)).toBeNull();
});
test('every minute is selectable and malformed or empty input survives until validation', () => {
  for (let minute = 0; minute < 60; minute++) {
    const time = '08:' + String(minute).padStart(2, '0');
    expect(clockTime(time)).toBe(time);
  }
  expect(clockTime('8:17')).toBe('08:17');
  expect(clockTime('23:59')).toBe('23:59');
  for (const invalid of ['', '08:', '12:60', '24:00', '8:7'])
    expect(clockTime(invalid)).toBeNull();
  const raw = {
    startDate: '01/04/2032',
    endDate: '02/04/2032',
    sHour: '',
    eHour: '08:',
  };
  expect(stayValues(raw)).toMatchObject({ sHour: '', eHour: '08:' });
  expect(dateError(stayValues(raw))).toBe('invalidTime');
  expect(dateError(stayValues({ ...raw, eHour: '' }))).toBeNull();
  expect(
    dateError(stayValues({ ...raw, endDate: raw.startDate, eHour: '' })),
  ).toBe('sameDayTimes');
});

test('the invalid endpoint receives focus even when a clock looks valid on an Israeli DST boundary', () => {
  const stay = {
    startDate: '2026-03-27',
    endDate: '2026-10-25',
    sHour: '08:17',
    eHour: '09:42',
  };
  for (const [change, field] of [
    [{ sHour: '02:15' }, 'sHour'],
    [{ eHour: '01:30' }, 'eHour'],
    [{ eHour: '09:42:20' }, 'eHour'],
    [{ startDate: '' }, 'startDate'],
    [{ endDate: '2026-09-31' }, 'endDate'],
    [{ endDate: stay.startDate, sHour: '' }, 'sHour'],
    [{ endDate: stay.startDate, eHour: '07:59' }, 'eHour'],
    [{ endDate: '2026-03-26' }, 'endDate'],
  ] as const) {
    const input = { ...stay, ...change };
    expect(errorField(input, dateError(input) ?? undefined)).toBe(field);
  }
  expect(errorField(stay, 'pastDate')).toBe('startDate');
  expect(errorField(stay, 'invalidDog')).toBeUndefined();
});
