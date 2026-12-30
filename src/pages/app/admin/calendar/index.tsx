import { OccupancySummary } from '@/lib/components/Invitations/OccupancySummary';
import PendingActionsRounded from '@mui/icons-material/PendingActionsRounded';
import WbSunnyRounded from '@mui/icons-material/WbSunnyRounded';
import PetsOutlined from '@mui/icons-material/PetsOutlined';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import { useMemo, useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import LoginRounded from '@mui/icons-material/LoginRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import NightsStayRounded from '@mui/icons-material/NightsStayRounded';
import styles from './Calendar.module.css';
import Button from '@mui/material/Button';
import ChevronLeftRounded from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import { useOperations } from '@/lib/context/operations';
import { useLanguage } from '@/lib/context/userContext';
import { displayDay, languageTag } from '@/lib/boarding/dates';
import {
  dayList,
  dogCount,
  operationsFor,
  liveLabel,
  shiftMonth,
} from '@/lib/boarding/calendar';
import { Heading, Refresh } from '@/lib/components/common/Boarding';
import { StaffBookings } from '@/lib/components/Invitations/StaffBookings';

const indicators = [
  { key: 'pending', Icon: PendingActionsRounded },
  { key: 'arrivals', Icon: LoginRounded },
  { key: 'departures', Icon: LogoutRounded },
  { key: 'dayCare', Icon: WbSunnyRounded },
  { key: 'nights', Icon: NightsStayRounded },
] as const;
type Group = (typeof indicators)[number]['key'] | 'unknown' | 'current';
type Day = ReturnType<ReturnType<typeof operationsFor>>;
const countFor = (view: Day, key: Group) =>
  key === 'pending' || key === 'unknown'
    ? view[key].length
    : dogCount(view[key]);
const labelFor = (view: Day, key: Group) =>
  view.mode === 'live'
    ? liveLabel(key)
    : key === 'pending' && view.mode === 'recorded'
      ? 'unresolved'
      : key;
function first(view: Day): Group {
  const order: Group[] = [
    'arrivals',
    'departures',
    'dayCare',
    'nights',
    'pending',
    'current',
    'unknown',
  ];
  return order.find((key) => view[key].length) ?? 'arrivals';
}
export default function Calendar() {
  const { items, rules, refresh, today } = useOperations();
  const { lang, t } = useLanguage();
  const project = useMemo(() => operationsFor(items, today), [items, today]);
  const [selected, select] = useState<string>();
  const day = selected ?? today;
  const { days, offset } = dayList(day);
  const focused = project(day);
  const [filter, setFilter] = useState<Group>(() => first(focused));
  function setDay(date: string) {
    select(date === today ? undefined : date);
    setFilter(first(project(date)));
  }
  const groups = [
    ...indicators,
    ...(focused.mode === 'live'
      ? [{ key: 'current', Icon: PetsOutlined } as const]
      : []),
    ...(focused.mode === 'recorded'
      ? [{ key: 'unknown', Icon: WarningAmberRounded } as const]
      : []),
  ];
  const active = groups.some((g) => g.key === filter) ? filter : first(focused);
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
      <div className={styles.layout}>
        <section className={'panel month ' + styles.calendar}>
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
          <div className={'monthGrid ' + styles.grid}>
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
              const schedule = project(date);
              const counts = indicators.map((indicator) => ({
                ...indicator,
                count: countFor(schedule, indicator.key),
              }));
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
                    t(schedule.mode),
                    ...counts.map(
                      ({ key, count }) =>
                        t(labelFor(schedule, key)) + ': ' + count,
                    ),
                    ...(rule ? [t(rule.mode)] : []),
                  ].join(', ')}
                  className={rule ? 'flagged' : ''}
                  onClick={() => setDay(date)}
                >
                  <b>{Number(date.slice(-2))}</b>
                  <span className={styles.counts} aria-hidden='true'>
                    {counts
                      .filter((c) => c.count > 0)
                      .map(({ key, Icon, count }) => (
                        <span
                          key={key}
                          className={styles[key]}
                          title={t(labelFor(schedule, key))}
                        >
                          <Icon fontSize='inherit' />
                          {count}
                        </span>
                      ))}
                  </span>
                </button>
              );
            })}
          </div>
          <ul className={styles.legend}>
            {indicators.map(({ key, Icon }) => (
              <li key={key} className={styles[key]}>
                <Icon fontSize='inherit' /> {t(key)}
              </li>
            ))}
            <li className='legend'>
              <span>{t('restrictions')}</span>
            </li>
          </ul>
        </section>
        <div className='stack small'>
          <h2>{displayDay(day, lang, true)}</h2>
          {flags.has(day) && (
            <p className='flagText'>
              {t(flags.get(day)!.mode)} · <bdi>{flags.get(day)!.reason}</bdi>
            </p>
          )}
          <h3>{t(focused.mode)}</h3>
          <p>
            {t(
              focused.mode === 'live'
                ? 'liveHelp'
                : focused.mode === 'recorded'
                  ? 'recordedHelp'
                  : 'forecastHelp',
            )}
          </p>
          <OccupancySummary day={day} />
          <div className='segmented'>
            {groups.map(({ key, Icon }) => (
              <button
                type='button'
                key={key}
                aria-pressed={active === key}
                onClick={() => setFilter(key)}
              >
                <Icon fontSize='small' /> {t(labelFor(focused, key))} ·{' '}
                {countFor(focused, key)}
              </button>
            ))}
          </div>
          <small>
            {t(
              active === 'pending' || active === 'unknown'
                ? 'bookingTotal'
                : 'dogTotal',
            )}
          </small>
          {!focused[active].length ? (
            <div className='empty'>{t('emptyGroup')}</div>
          ) : (
            <StaffBookings
              key={day + active}
              items={focused[active]}
              refresh={refresh}
              readOnly={
                focused.mode === 'recorded' ||
                (focused.mode === 'forecast' && active !== 'pending')
              }
            />
          )}
        </div>
      </div>
    </>
  );
}
