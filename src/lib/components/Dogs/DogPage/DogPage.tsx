import { useId, useState } from 'react';
import { useRouter } from 'next/router';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { useResource } from '@/lib/boarding/client';
import { BookingList } from '../../Invitations/Invitations';
import type { IDog, IBooking } from '@/lib/boarding/model';
import { useUserContext } from '@/lib/context/userContext';
import { Heading, Loaded, Panel, Problem } from '../../common/Boarding';
import { privatePhotosEnabled } from '@/lib/firebase/featureFlags';
import DogGallery from '../DogGallery/DogGallery';
import DogForm from '../DogForm';

function DogCard({ dog }: { dog: IDog }) {
  const router = useRouter();
  const { t, user } = useUserContext();
  const history = useResource<IBooking[]>(user, 'invitation');
  const id = useId();
  const [tab, setTab] = useState<'details' | 'history'>('details');
  return (
    <div className='stack'>
      <Tabs
        aria-label={t('dogDetails')}
        value={tab}
        onChange={(_, value) => setTab(value)}
        selectionFollowsFocus
        variant='fullWidth'
      >
        <Tab
          id={id + '-details-tab'}
          aria-controls={id + '-details-panel'}
          label={t('dogDetails')}
          value='details'
          wrapped
          sx={{ minWidth: 0 }}
        />
        <Tab
          id={id + '-history-tab'}
          aria-controls={id + '-history-panel'}
          label={t('dogHistory')}
          value='history'
          wrapped
          sx={{ minWidth: 0 }}
        />
      </Tabs>
      <div
        role='tabpanel'
        id={id + '-details-panel'}
        aria-labelledby={id + '-details-tab'}
        hidden={tab !== 'details'}
      >
        <div className='stack'>
          {privatePhotosEnabled && <DogGallery dogId={dog.id} />}
          <DogForm
            dog={dog}
            onSaved={async () => {
              await router.push('/app/dogs');
            }}
          />
        </div>
      </div>
      <div
        role='tabpanel'
        id={id + '-history-panel'}
        aria-labelledby={id + '-history-tab'}
        hidden={tab !== 'history'}
        tabIndex={0}
      >
        <Panel title='dogHistory'>
          <Loaded resource={history}>
            {(items) => (
              <BookingList
                items={items.filter((b) => b.dogs.some((d) => d.id === dog.id))}
              />
            )}
          </Loaded>
        </Panel>
      </div>
    </div>
  );
}

export default function DogPage() {
  const router = useRouter();
  const { user } = useUserContext();
  const resource = useResource<IDog[]>(user, 'dogs');
  return (
    <div className='narrow'>
      <Heading title='editDog' />
      <Loaded resource={resource}>
        {(dogs) => {
          const dog = dogs.find((d) => d.id === router.query.dogId);
          return dog ? (
            <DogCard key={dog.id} dog={dog} />
          ) : (
            <Problem code='notFound' />
          );
        }}
      </Loaded>
    </div>
  );
}
