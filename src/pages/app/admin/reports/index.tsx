import { useState } from 'react';
import Link from 'next/link';
import { Temporal } from '@js-temporal/polyfill';
import { useOperations } from '@/lib/context/operations';
import { useLanguage } from '@/lib/context/userContext';
import { dogCount, scheduled } from '@/lib/boarding/calendar';
import { hotelDay, overlaps } from '@/lib/boarding/dates';
import { statuses } from '@/lib/boarding/model';
import {
  Heading,
  Panel,
  Field,
  Status,
  Problem,
  Refresh,
} from '@/lib/components/common/Boarding';
import { StaffBookings } from '@/lib/components/Invitations/StaffBookings';

export default function Reports() {
  const { items, refresh } = useOperations();
  const { t } = useLanguage();
  const today = Temporal.PlainDate.from(hotelDay());
  const [from, setFrom] = useState(today.with({ day: 1 }).toString());
  const [through, setThrough] = useState(
    today.with({ day: today.daysInMonth }).toString(),
  );
  const [selected, setSelected] = useState('');
  const valid = from && through && through >= from;
  const range = valid ? items.filter((b) => overlaps(b, from, through)) : [];
  const stays = range.filter(scheduled);
  const movements = {
    arrivals: stays.filter((b) => b.startDate >= from),
    departures: stays.filter((b) => b.endDate <= through),
  };
  const totals = stays.reduce((total, stay) => {
    const start = Temporal.PlainDate.from(
      stay.startDate < from ? from : stay.startDate,
    );
    const end =
      stay.endDate > through
        ? Temporal.PlainDate.from(through).add({ days: 1 })
        : Temporal.PlainDate.from(stay.endDate);
    return total + start.until(end).days * stay.dogs.length;
  }, 0);
  const visible = range.filter((b) => !selected || b.status === selected);
  return (
    <>
      <Link href='/app/admin'>{t('returnToDesk')}</Link>
      <Heading title='reports'>
        <Refresh onClick={refresh} />
      </Heading>
      <div className='toolbar'>
        <Field
          label='from'
          type='date'
          value={from}
          dir='ltr'
          onChange={(e) => setFrom(e.target.value)}
        />
        <Field
          label='through'
          type='date'
          value={through}
          dir='ltr'
          onChange={(e) => setThrough(e.target.value)}
        />
      </div>
      {!valid ? (
        <Problem code={from && through ? 'reversedDates' : 'invalidDate'} />
      ) : (
        <div className='stack'>
          <Panel title='stays'>
            <div className='reportNumbers'>
              <div>
                <strong>{stays.length}</strong>
                {t('bookingTotal')}
              </div>
              <div>
                <strong>{dogCount(stays)}</strong>
                {t('dogTotal')}
              </div>
              <div>
                <strong>{totals}</strong>
                {t('dogNights')}
              </div>
              <div>
                <strong>{movements.arrivals.length}</strong>
                {t('arrivals')}
              </div>
              <div>
                <strong>{movements.departures.length}</strong>
                {t('departures')}
              </div>
            </div>
            <p>{t('dayHelp')}</p>
          </Panel>
          <Panel title='status'>
            <div className='segmented'>
              <button
                type='button'
                aria-pressed={!selected}
                onClick={() => setSelected('')}
              >
                {t('all')} · {range.length}
              </button>
              {statuses
                .filter((s) => s !== 'draft')
                .map((s) => (
                  <button
                    type='button'
                    key={s}
                    aria-pressed={selected === s}
                    onClick={() => setSelected(s)}
                  >
                    <Status value={s} />{' '}
                    {range.filter((b) => b.status === s).length}
                  </button>
                ))}
            </div>
          </Panel>
          <StaffBookings items={visible} refresh={refresh} />
        </div>
      )}
    </>
  );
}
