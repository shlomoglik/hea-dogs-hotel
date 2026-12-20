import { useState } from 'react';
import Link from 'next/link';
import Button from '@mui/material/Button';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import { Heading, Loaded, Refresh } from '@/lib/components/common/Boarding';

type SuggestionPage = {
  items: { name: string; count: number; status: 'pending' }[];
  next: string | null;
};

export default function BreedSuggestions() {
  const { user, t, lang } = useUserContext();
  const [cursors, setCursors] = useState<string[]>([]);
  const after = cursors.at(-1);
  const resource = useResource<SuggestionPage>(
    user,
    'admin/breeds/suggestions' +
      (after ? '?after=' + encodeURIComponent(after) : ''),
  );
  return (
    <div className='narrow'>
      <Link href='/app/admin/settings'>{t('settings')}</Link>
      <Heading title='breedSuggestions'>
        <Refresh onClick={resource.refresh} />
      </Heading>
      <Loaded resource={resource}>
        {({ items, next }) => (
          <>
            {items.length ? (
              <ul className='stack small'>
                {items.map(({ name, count }) => (
                  <li key={name} className='panel stack small'>
                    <bdi>{name}</bdi>
                    <span>
                      {t('breedSuggestionAccounts')} ·{' '}
                      {new Intl.NumberFormat(lang).format(count)}
                    </span>
                    <span>{t('breedSuggestionPending')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>{t('noResults')}</p>
            )}
            <div className='actions'>
              <Button
                disabled={!after}
                onClick={() => setCursors((items) => items.slice(0, -1))}
              >
                {t('previous')}
              </Button>
              <Button
                disabled={!next}
                onClick={() => next && setCursors((items) => [...items, next])}
              >
                {t('next')}
              </Button>
            </div>
          </>
        )}
      </Loaded>
    </div>
  );
}
