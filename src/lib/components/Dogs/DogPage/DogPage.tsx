import { useRouter } from 'next/router';
import { useResource } from '@/lib/boarding/client';
import { BookingList } from '../../Invitations/Invitations';
import type { IDog, IBooking } from '@/lib/boarding/model';
import { useUserContext } from '@/lib/context/userContext';
import { Heading, Loaded, Panel, Problem } from '../../common/Boarding';
import { privatePhotosEnabled } from '@/lib/firebase/featureFlags';
import DogGallery from '../DogGallery/DogGallery';
import DogForm from '../DogForm';
export default function DogPage() {
  const router = useRouter();
  const { user } = useUserContext();
  const resource = useResource<IDog[]>(user, 'dogs');
  const history = useResource<IBooking[]>(user, 'invitation');
  return (
    <div className='narrow'>
      <Heading title='editDog' />
      <Loaded resource={resource}>
        {(dogs) => {
          const dog = dogs.find((d) => d.id === router.query.dogId);
          return dog ? (
            <div className='stack'>
              {privatePhotosEnabled && (
                <DogGallery key={'gallery-' + dog.id} dogId={dog.id} />
              )}
              <DogForm
                key={dog.id}
                dog={dog}
                onSaved={async () => {
                  await router.push('/app/dogs');
                }}
              />
              <Panel title='dogHistory'>
                <Loaded resource={history}>
                  {(items) => (
                    <BookingList
                      items={items.filter((b) =>
                        b.dogs.some((d) => d.id === dog.id),
                      )}
                    />
                  )}
                </Loaded>
              </Panel>
            </div>
          ) : (
            <Problem code='notFound' />
          );
        }}
      </Loaded>
    </div>
  );
}
