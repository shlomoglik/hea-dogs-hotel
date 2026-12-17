import { useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import Button from '@mui/material/Button';
import ChevronLeftRounded from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import { useOperations } from '@/lib/context/operations';
import { useLanguage } from '@/lib/context/userContext';
import { hotelDay, displayDay, languageTag } from '@/lib/boarding/dates';
import {
  dayList,
  dogCount,
  scheduleFor,
  shiftMonth,
} from '@/lib/boarding/calendar';
import { Heading, Refresh } from '@/lib/components/common/Boarding';
import { StaffBookings } from '@/lib/components/Invitations/StaffBookings';

const groups = ['stays', 'arrivals', 'departures', 'nights'] as const;
export default function Calendar() {
  const { items, rules, refresh } = useOperations();
  const { lang, t } = useLanguage();
  const today = hotelDay();
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState<(typeof groups)[number]>('stays');
  const { days, offset } = dayList(day);
  const focused = scheduleFor(items, day);
  const flags = new Map(
    rules.filter((r) => r.mode !== 'clear').map((r) => [r.day, r]),
  );
  const locale = languageTag(lang);
  const month = Temporal.PlainDate.from(day).toLocaleString(locale, {
    month: 'long',
    year: 'numeric',
  });
  const firstSunday = Temporal.PlainDate.from(days[0]).subtract({
    days: offset,
  });
  return (
    <>
      <Heading title='calendar'>
        <Refresh onClick={refresh} />
      </Heading>
      <div className='stack'>
        <section className='panel month'>
          <div className='spread'>
            <div className='actions'>
              <button
                type='button'
                className='iconButton'
                aria-label={t('previous')}
                onClick={() => setDay(shiftMonth(day, -1))}
              >
                {lang === 'he' ? (
                  <ChevronRightRounded />
                ) : (
                  <ChevronLeftRounded />
                )}
              </button>
              <h2>{month}</h2>
              <button
                type='button'
                className='iconButton'
                aria-label={t('next')}
                onClick={() => setDay(shiftMonth(day, 1))}
              >
                {lang === 'he' ? (
                  <ChevronLeftRounded />
                ) : (
                  <ChevronRightRounded />
                )}
              </button>
            </div>
            <Button onClick={() => setDay(today)}>{t('today')}</Button>
          </div>
          <div className='monthGrid'>
            {Array.from({ length: 7 }, (_, i) => (
              <b key={i}>
                {firstSunday
                  .add({ days: i })
                  .toLocaleString(locale, { weekday: 'short' })}
              </b>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <span key={'empty' + i} />
            ))}
            {days.map((date) => {
              const schedule = scheduleFor(items, date);
              const count = dogCount(schedule.nights);
              const rule = flags.get(date);
              return (
                <button
                  type='button'
                  key={date}
                  data-date={date}
                  aria-pressed={day === date}
                  aria-current={date === today ? 'date' : undefined}
                  aria-label={[
                    displayDay(date, lang),
                    t('nights'),
                    count,
                    rule ? t(rule.mode) : '',
                  ].join(' ')}
                  className={rule ? 'flagged' : ''}
                  onClick={() => setDay(date)}
                >
                  <b>{Number(date.slice(-2))}</b>
                  <span>{count}</span>
                </button>
              );
            })}
          </div>
          <p className='legend'>
            {t('nights')} · <span>{t('restrictions')}</span>
          </p>
        </section>
        <div className='stack small'>
          <h2>{displayDay(day, lang, true)}</h2>
          {flags.has(day) && (
            <p className='flagText'>
              {t(flags.get(day)!.mode)} · <bdi>{flags.get(day)!.reason}</bdi>
            </p>
          )}
          <p>{t('dayHelp')}</p>
          <div className='segmented'>
            {groups.map((group) => (
              <button
                type='button'
                aria-pressed={filter === group}
                key={group}
                onClick={() => setFilter(group)}
              >
                {t(group)} ·{' '}
                {group === 'nights'
                  ? dogCount(focused[group])
                  : focused[group].length}
              </button>
            ))}
          </div>
        </div>
        <StaffBookings items={focused[filter]} refresh={refresh} />
      </div>
    </>
  );
}
