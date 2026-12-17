import Link from 'next/link';
import { useState } from 'react';
import { useUserContext } from '@/lib/context/userContext';
import { usePages } from '@/lib/boarding/client';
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
  const dogs = usePages<IStaffDog>(user, 'admin/dogs');
  const [search, setSearch] = useState('');
  return (
    <>
      <Link href='/app/admin/users'>{t('people')}</Link>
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
                <div
                  className='panel stack small'
                  key={dog.ownerId + '/' + dog.id}
                >
                  <DogDetails dog={dog} />
                  <Link href={'/app/admin/users/' + dog.ownerId}>
                    {t('viewCustomer')}
                  </Link>
                </div>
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
