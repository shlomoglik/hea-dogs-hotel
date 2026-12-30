import { Temporal } from '@js-temporal/polyfill';

export const hotelZone = 'Asia/Jerusalem';
export const currency = 'ILS';
export type ILocale = 'he' | 'en';

export type IStay = {
  startDate: string;
  endDate: string;
  sHour: string;
  eHour: string;
};

export function hotelDay(now = new Date()) {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(hotelZone)
    .toPlainDate()
    .toString();
}

export function moveDay(date: string, days: number) {
  return Temporal.PlainDate.from(date).add({ days }).toString();
}

export function localInstant(date: string, time: string) {
  // Missing and repeated wall times during DST changes need an explicit resolution.
  return Temporal.PlainDateTime.from(date + 'T' + time)
    .toZonedDateTime(hotelZone, { disambiguation: 'reject' })
    .toInstant();
}

export function dateError(stay: IStay, today?: string) {
  const { startDate, endDate, sHour, eHour } = stay;
  for (const [date, time] of [
    [startDate, sHour],
    [endDate, eHour],
  ]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000'))
      return 'invalidDate';
    try {
      Temporal.PlainDate.from(date);
    } catch {
      return 'invalidDate';
    }
    if (time) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return 'invalidTime';
      try {
        localInstant(date, time);
      } catch {
        return 'invalidTime';
      }
    }
  }
  if (startDate > endDate) return 'reversedDates';
  if (startDate === endDate && (!sHour || !eHour || sHour >= eHour))
    return 'sameDayTimes';
  if (today && startDate < today) return 'pastDate';
  return null;
}

// A departure is searchable on the last day but occupies no bed that night.
export function overlaps(stay: IStay, from: string, through: string) {
  return stay.startDate <= through && stay.endDate >= from;
}
export function overnight(stay: IStay, day: string) {
  return stay.startDate <= day && stay.endDate > day;
}

export const languageTag = (locale: ILocale) =>
  locale === 'he' ? 'he-IL' : 'en-GB';

export function displayDay(day: string, locale: ILocale, withWeekday = false) {
  if (!day) return '—';
  return Temporal.PlainDate.from(day).toLocaleString(languageTag(locale), {
    weekday: withWeekday ? 'short' : undefined,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function displayTimestamp(timestamp: string, locale: ILocale) {
  return new Intl.DateTimeFormat(languageTag(locale), {
    timeZone: hotelZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp));
}

export type Service = 'dayCare' | 'boarding';
export function serviceFor(stay: IStay): Service | 'unknownService' {
  if (dateError(stay)) return 'unknownService';
  return stay.startDate === stay.endDate ? 'dayCare' : 'boarding';
}
