import { useState } from 'react';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import type { IBooking } from '@/lib/boarding/model';
import {
  Heading,
  Loaded,
  Refresh,
  Field,
} from '@/lib/components/common/Boarding';
import { StaffBookings } from '@/lib/components/Invitations/StaffBookings';
import {
  StatusFilter,
  dogNames,
} from '@/lib/components/Invitations/Invitations';

export default function StaffRequests() {
  const { user } = useUserContext();
  const resource = useResource<IBooking[]>(user, 'admin/invitations');
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  return (
    <>
      <Heading title='requests'>
        <Refresh onClick={resource.refresh} />
      </Heading>
      <div className='toolbar'>
        <Field
          type='search'
          label='search'
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <StatusFilter value={filter} set={setFilter} />
      </div>
      <Loaded resource={resource}>
        {(items) => {
          const filtered = items.filter(
            (b) =>
              (!filter || b.status === filter) &&
              [b.ownerName, b.phone, dogNames(b)]
                .join(' ')
                .toLowerCase()
                .includes(search.trim().toLowerCase()),
          );
          return (
            <StaffBookings
              refresh={resource.refresh}
              items={filtered.sort(
                (a, b) =>
                  Number(b.status === 'send_for_confirmation') -
                    Number(a.status === 'send_for_confirmation') ||
                  a.startDate.localeCompare(b.startDate),
              )}
            />
          );
        }}
      </Loaded>
    </>
  );
}
