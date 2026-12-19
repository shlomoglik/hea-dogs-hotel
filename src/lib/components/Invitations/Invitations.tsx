import { useState } from 'react';
import Link from 'next/link';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import AddRounded from '@mui/icons-material/AddRounded';
import { useLanguage, useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import { useBookingUpdates } from '@/lib/hooks/useBookingUpdates';
import { displayDay } from '@/lib/boarding/dates';
import { statuses, type IBooking } from '@/lib/boarding/model';
import {
  Heading,
  Loaded,
  PrimaryLink,
  Refresh,
  SelectField,
  Status,
} from '../common/Boarding';

export function Dates({ booking: b }: { booking: IBooking }) {
  const { lang } = useLanguage();
  return (
    <span className='dates'>
      <span>
        {displayDay(b.startDate, lang)} <bdi>{b.sHour}</bdi>
      </span>{' '}
      –{' '}
      <span>
        {displayDay(b.endDate, lang)} <bdi>{b.eHour}</bdi>
      </span>
    </span>
  );
}
export function dogNames(b: IBooking) {
  return b.dogs.map((d) => d.dogName).join(', ');
}
export function BookingList({ items }: { items: IBooking[] }) {
  const { t } = useLanguage();
  return items.length ? (
    <div className='stack small'>
      {items.map((b) => (
        <Link
          className='bookingRow'
          key={b.id}
          href={'/app/invitations/' + b.id}
        >
          <span className='petIcon'>
            <CalendarMonthOutlined />
          </span>
          <div>
            <b dir='auto'>{dogNames(b)}</b>{' '}
            {b.archived && <small>{t('archive')}</small>}
            <Dates booking={b} />
          </div>
          <Status value={b.status} />
        </Link>
      ))}
    </div>
  ) : (
    <div className='empty'>{t('noStays')}</div>
  );
}
export function StatusFilter({
  staff = false,
  value,
  set,
}: {
  staff?: boolean;
  value: string;
  set: (value: string) => void;
}) {
  const { t } = useLanguage();
  return (
    <SelectField
      label='status'
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value=''>{t('all')}</option>
      {statuses
        .filter((s) => !staff || s !== 'draft')
        .map((s) => (
          <option value={s} key={s}>
            {t(s)}
          </option>
        ))}
    </SelectField>
  );
}
export default function Invitations() {
  const { user, t } = useUserContext();
  const resource = useResource<IBooking[]>(user, 'invitation');
  useBookingUpdates('owner', resource.refresh);
  const [filter, setFilter] = useState('');
  return (
    <>
      <Heading title='bookings'>
        <PrimaryLink href='/app/invitations/new'>
          <AddRounded />
          {t('newBooking')}
        </PrimaryLink>
      </Heading>
      <div className='toolbar'>
        <StatusFilter value={filter} set={setFilter} />
        <Refresh onClick={resource.refresh} />
      </div>
      <Loaded resource={resource}>
        {(items) => (
          <BookingList
            items={items
              .filter((b) => !filter || b.status === filter)
              .sort((a, b) => b.startDate.localeCompare(a.startDate))}
          />
        )}
      </Loaded>
    </>
  );
}
