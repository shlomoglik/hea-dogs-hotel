import Link from 'next/link';
import { useState } from 'react';
import Button from '@mui/material/Button';
import { usePages } from '@/lib/boarding/client';
import { customerDirectory, type ICustomer } from '@/lib/boarding/directory';
import { useUserContext } from '@/lib/context/userContext';
import { useOperations } from '@/lib/context/operations';
import {
  Heading,
  Loaded,
  Refresh,
  Field,
} from '@/lib/components/common/Boarding';

export default function Customers() {
  const { user, t } = useUserContext();
  const { items, refresh } = useOperations();
  const profiles = usePages<ICustomer>(user, 'admin/users');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(36);
  return (
    <>
      <Heading title='people'>
        <div className='actions'>
          <Link href='/app/admin/dogs'>{t('allDogs')}</Link>
          <Refresh
            onClick={() => {
              void refresh();
              void profiles.refresh();
            }}
          />
        </div>
      </Heading>
      <div className='toolbar'>
        <Field
          type='search'
          label='search'
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <Loaded resource={profiles}>
        {(records) => {
          const matches = customerDirectory(records, items, query);
          if (!matches.length) return <p>{t('noResults')}</p>;
          return (
            <div className='stack'>
              <div className='cards'>
                {matches.slice(0, limit).map((c) => (
                  <Link
                    key={c.id}
                    href={'/app/admin/users/' + c.id}
                    className='panel customerCard'
                  >
                    <h3 dir='auto'>{c.ownerName || c.email}</h3>
                    <p>
                      <bdi>{c.phone}</bdi>
                    </p>
                    <p dir='auto'>{c.names.join(' · ')}</p>
                  </Link>
                ))}
              </div>
              {matches.length > limit && (
                <Button onClick={() => setLimit(limit + 36)}>
                  {t('more')}
                </Button>
              )}
            </div>
          );
        }}
      </Loaded>
    </>
  );
}
