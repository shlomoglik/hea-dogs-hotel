import { DateTimeField } from '@/lib/components/common/StayField';
import { calendarDate } from '@/lib/boarding/formDates';
import { useState } from 'react';
import Link from 'next/link';
import { Temporal } from '@js-temporal/polyfill';
import { useOperations } from '@/lib/context/operations';
import { useLanguage } from '@/lib/context/userContext';
import { bookedDogNights, dogCount, scheduled } from '@/lib/boarding/calendar';
import { hotelDay, overlaps } from '@/lib/boarding/dates';
import { statuses } from '@/lib/boarding/model';
import {
  Heading,
  Panel,
  Status,
  Problem,
  Refresh,
} from '@/lib/components/common/Boarding';
import { StaffBookings } from '@/lib/components/Invitations/StaffBookings';

export default function Reports() {
  const { items, refresh } = useOperations();
  const { t } = useLanguage();
  const today = Temporal.PlainDate.from(hotelDay());
  const [fromText, setFrom] = useState(today.with({ day: 1 }).toString());
  const [throughText, setThrough] = useState(
    today.with({ day: today.daysInMonth }).toString(),
  );
  const from = calendarDate(fromText) ?? '';
  const through = calendarDate(throughText) ?? '';
  const [selected, setSelected] = useState('');
  const valid = from && through && through >= from;
  const range = valid ? items.filter((b) => overlaps(b, from, through)) : [];
  const stays = range.filter(scheduled);
  const movements = {
    arrivals: stays.filter((b) => b.startDate >= from),
    departures: stays.filter((b) => b.endDate <= through),
  };
  const totals = valid ? bookedDogNights(stays, from, through) : 0;
  const visible = range.filter((b) => !selected || b.status === selected);
  return (
    <>
      <Link href='/app/admin'>{t('returnToDesk')}</Link>
      <Heading title='reports'>
        <Refresh onClick={refresh} />
      </Heading>
      <div className='toolbar'>
        <DateTimeField
          label='from'
          kind='date'
          allowPast
          value={fromText}
          onChange={setFrom}
        />
        <DateTimeField
          label='through'
          kind='date'
          allowPast
          value={throughText}
          onChange={setThrough}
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
