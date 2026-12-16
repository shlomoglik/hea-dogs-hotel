import { useRouter } from 'next/router';
import { useResource } from '@/lib/boarding/client';
import type { IDog } from '@/lib/boarding/model';
import { useUserContext } from '@/lib/context/userContext';
import { Heading, Loaded, Problem } from '../../common/Boarding';
import DogForm from '../DogForm';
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
            <DogForm
              key={dog.id}
              dog={dog}
              onSaved={async () => {
                await router.push('/app/dogs');
              }}
            />
          ) : (
            <Problem code='notFound' />
          );
        }}
      </Loaded>
    </div>
  );
}
