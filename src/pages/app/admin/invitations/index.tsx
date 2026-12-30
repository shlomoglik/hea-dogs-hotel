import { DateTimeField } from '@/lib/components/common/StayField';
import { calendarDate } from '@/lib/boarding/formDates';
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
import { serviceFor } from '@/lib/boarding/dates';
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
  const [fromText, setFrom] = useState('');
  const [throughText, setThrough] = useState('');
  const from = calendarDate(fromText) ?? '';
  const through = calendarDate(throughText) ?? '';
  const [mode, setMode] = useState<IRangeFilter>('overlap');
  const upcoming = mode === 'upcoming';
  const { today } = useOperations();
  const [service, setService] = useState('');
  const malformed =
    !upcoming && ((!!fromText && !from) || (!!throughText && !through));
  const invalid = malformed || (!upcoming && through !== '' && from > through);
  const filtered = invalid
    ? []
    : items
        .filter(
          (b) =>
            (!service || serviceFor(b) === service) &&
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
        <ChoiceField
          label='service'
          empty='all'
          value={service}
          onChange={setService}
          options={['dayCare', 'boarding', 'unknownService']}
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
          options={[
            'overlap',
            'contained',
            { value: 'upcoming', label: t('plans') },
          ]}
        />
        {!upcoming && (
          <>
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
          </>
        )}
      </div>
      {invalid ? (
        <Problem code={malformed ? 'invalidDate' : 'reversedDates'} />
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
