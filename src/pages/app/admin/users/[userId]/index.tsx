import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/router';
import { useResource } from '@/lib/boarding/client';
import type { ICustomerDetail } from '@/lib/boarding/directory';
import { byArrival } from '@/lib/boarding/calendar';
import { useUserContext } from '@/lib/context/userContext';
import { useOperations } from '@/lib/context/operations';
import {
  Heading,
  Loaded,
  Detail,
  Panel,
  Problem,
  SelectField,
} from '@/lib/components/common/Boarding';
import { DogDetails } from '@/lib/components/Dogs/Dogs';
import { StaffBookings } from '@/lib/components/Invitations/StaffBookings';

export default function Customer() {
  const { user, t } = useUserContext();
  const { items, refresh } = useOperations();
  const uid = String(useRouter().query.userId);
  const resource = useResource<ICustomerDetail>(
    user,
    'admin/users/detail?ownerId=' + encodeURIComponent(uid),
  );
  const [selected, setSelected] = useState('');
  const history = items
    .filter((b) => b.ownerId === uid)
    .sort((a, b) => byArrival(b, a));
  return (
    <>
      <Link href='/app/admin/users'>{t('people')}</Link>
      <Heading title='detailsFor' />
      <Loaded resource={resource}>
        {({ customer, dogs }) => {
          if (!customer.ownerName && !dogs.length && !history.length)
            return <Problem code='notFound' />;
          return (
            <div className='stack'>
              <Panel title='contact'>
                <dl className='fields'>
                  {(['ownerName', 'phone', 'email'] as const).map((key) => (
                    <Detail key={key} label={key}>
                      {customer[key] || history[0]?.[key]}
                    </Detail>
                  ))}
                </dl>
              </Panel>
              <Panel title='linkedDogs'>
                <div className='cards'>
                  {dogs.map((dog) => (
                    <DogDetails key={dog.id} dog={dog} />
                  ))}
                </div>
              </Panel>
              <div className='spread'>
                <h2>{t('timeline')}</h2>
                <SelectField
                  label='dog'
                  value={selected}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  <option value=''>{t('all')}</option>
                  {dogs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.dogName}
                    </option>
                  ))}
                </SelectField>
              </div>
              <StaffBookings
                refresh={refresh}
                items={history.filter(
                  (b) => !selected || b.dogs.some((d) => d.id === selected),
                )}
              />
            </div>
          );
        }}
      </Loaded>
    </>
  );
}
