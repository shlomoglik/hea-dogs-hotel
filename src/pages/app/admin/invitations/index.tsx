import { ChoiceField } from '@/lib/components/common/ChoiceField';
import { useState } from 'react';
import { useLanguage } from '@/lib/context/userContext';
import { useOperations } from '@/lib/context/operations';
import { genders } from '@/lib/boarding/model';
import {
  byArrival,
  dogCount,
  inRange,
  searchBooking,
  type IRangeFilter,
} from '@/lib/boarding/calendar';
import { hotelDay } from '@/lib/boarding/dates';
import {
  Heading,
  Refresh,
  Field,
  Problem,
} from '@/lib/components/common/Boarding';
import { StaffBookings } from '@/lib/components/Invitations/StaffBookings';
import { StatusFilter } from '@/lib/components/Invitations/Invitations';

export default function StaffRequests() {
  const { t } = useLanguage();
  const { items, refresh } = useOperations();
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [sex, setSex] = useState('');
  const [from, setFrom] = useState('');
  const [through, setThrough] = useState('');
  const [mode, setMode] = useState<IRangeFilter>('overlap');
  const upcoming = mode === 'upcoming';
  const today = hotelDay();
  const invalid = !upcoming && through !== '' && from > through;
  const filtered = invalid
    ? []
    : items
        .filter(
          (b) =>
            (!filter || b.status === filter) &&
            (!sex || b.dogs.some((d) => d.dogGender === sex)) &&
            searchBooking(b, search) &&
            inRange(b, from, through, mode, today),
        )
        .sort(
          (a, b) =>
            Number(b.status === 'send_for_confirmation') -
              Number(a.status === 'send_for_confirmation') || byArrival(a, b),
        );
  return (
    <>
      <Heading title='requests'>
        <Refresh onClick={refresh} />
      </Heading>
      <div className='toolbar'>
        <Field
          type='search'
          label='search'
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <StatusFilter staff value={filter} set={setFilter} />
        <ChoiceField
          label='dogGender'
          empty='all'
          value={sex}
          onChange={setSex}
          options={genders}
        />
      </div>
      <div className='toolbar'>
        <ChoiceField
          label='rangeMode'
          empty={null}
          value={mode}
          onChange={(value) => setMode(value as IRangeFilter)}
          options={['overlap', 'contained', { value: 'upcoming', label: t('plans') }]}
        />
        {!upcoming && (
          <>
            <Field
              label='from'
              type='date'
              dir='ltr'
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <Field
              label='through'
              type='date'
              dir='ltr'
              value={through}
              onChange={(e) => setThrough(e.target.value)}
            />
          </>
        )}
      </div>
      {invalid ? (
        <Problem code='reversedDates' />
      ) : (
        <div className='stack small'>
          <p>
            {filtered.length} {t('bookingTotal')} · {dogCount(filtered)}{' '}
            {t('dogTotal')}
          </p>
          <StaffBookings items={filtered} refresh={refresh} />
        </div>
      )}
    </>
  );
}
