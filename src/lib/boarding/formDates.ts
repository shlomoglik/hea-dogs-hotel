import { Temporal } from '@js-temporal/polyfill';
import { dateError, type IStay } from './dates';

// Preserve incomplete text while editing. Leave invalid values for the shared
// date validator so a typo never becomes a different date or a blank time.
export function calendarDate(text: string) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const day = match
    ? [match[3], match[2].padStart(2, '0'), match[1].padStart(2, '0')].join('-')
    : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith('0000')) return null;
  try {
    return Temporal.PlainDate.from(day).toString();
  } catch {
    return null;
  }
}

export function clockTime(text: string) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text);
  return match ? match[1].padStart(2, '0') + ':' + match[2] : null;
}

export function stayValues(raw: IStay): IStay {
  return {
    startDate: calendarDate(raw.startDate) ?? raw.startDate,
    endDate: calendarDate(raw.endDate) ?? raw.endDate,
    sHour: clockTime(raw.sHour) ?? raw.sHour,
    eHour: clockTime(raw.eHour) ?? raw.eHour,
  };
}

// Map existing validation results to the field that needs attention.
// Reuse the same local-time check to distinguish the two clocks on DST days.
export function errorField(
  dates: IStay,
  error?: string,
): keyof IStay | undefined {
  switch (error) {
    case 'invalidDate':
      return calendarDate(dates.startDate) ? 'endDate' : 'startDate';
    case 'invalidTime':
      return dateError({ ...dates, eHour: '' }) === 'invalidTime'
        ? 'sHour'
        : 'eHour';
    case 'boardingHelp':
    case 'reversedDates':
      return 'endDate';
    case 'pastDate':
      return 'startDate';
    case 'sameDayTimes':
      return dates.sHour ? 'eHour' : 'sHour';
  }
}
