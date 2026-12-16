import { useState } from 'react';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import type { IStaffDog } from '@/lib/boarding/model';
import {
  Heading,
  Loaded,
  Refresh,
  Field,
} from '@/lib/components/common/Boarding';
import { DogDetails } from '@/lib/components/Dogs/Dogs';
export default function StaffDogs() {
  const { user, t } = useUserContext();
  const dogs = useResource<IStaffDog[]>(user, 'admin/dogs');
  const [search, setSearch] = useState('');
  return (
    <>
      <Heading title='allDogs'>
        <Refresh onClick={dogs.refresh} />
      </Heading>
      <div className='toolbar'>
        <Field
          label='dogName'
          type='search'
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <Loaded resource={dogs}>
        {(items) => {
          const visible = items.filter((d) =>
            d.dogName.toLowerCase().includes(search.trim().toLowerCase()),
          );
          return visible.length ? (
            <div className='cards'>
              {visible.map((dog) => (
                <DogDetails dog={dog} key={dog.ownerId + '/' + dog.id} />
              ))}
            </div>
          ) : (
            <div className='empty'>{t('noResults')}</div>
          );
        }}
      </Loaded>
    </>
  );
}
