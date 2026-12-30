import { useState } from 'react';
import { useOperations } from '@/lib/context/operations';
import { useLanguage } from '@/lib/context/userContext';
import {
  liveLabel,
  boardFor,
  dogCount,
  searchBooking,
} from '@/lib/boarding/calendar';
import { displayDay } from '@/lib/boarding/dates';
import { Heading, Refresh, Field } from '@/lib/components/common/Boarding';
import { StaffBookings } from '@/lib/components/Invitations/StaffBookings';

const groups = [
  'current',
  'arrivals',
  'departures',
  'nights',
  'alerts',
] as const;
export default function Daily() {
  const { today, items, rules, refresh } = useOperations();
  const { t, lang } = useLanguage();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof groups)[number]>('current');
  const board = boardFor(
    items.filter((b) => searchBooking(b, query)),
    today,
    rules,
  );
  return (
    <>
      <Heading title='daily' subtitle={displayDay(today, lang, true)}>
        <Refresh onClick={refresh} />
      </Heading>
      <div className='stack'>
        <Field
          type='search'
          label='search'
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className='segmented'>
          {groups.map((group) => (
            <button
              type='button'
              key={group}
              aria-pressed={group === filter}
              onClick={() => setFilter(group)}
            >
              {t(liveLabel(group))} · {dogCount(board[group])}
            </button>
          ))}
        </div>
        {filter === 'current' && !board.current.length && !query ? (
          <p>{t('noCurrent')}</p>
        ) : (
          <StaffBookings
            key={filter}
            items={board[filter]}
            refresh={refresh}
            showCare
          />
        )}
      </div>
    </>
  );
}
