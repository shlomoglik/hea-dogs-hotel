import { dogAgeLabel } from '@/lib/boarding/dogAgeDisplay';
import Link from 'next/link';
import AddRounded from '@mui/icons-material/AddRounded';
import PetsRounded from '@mui/icons-material/PetsRounded';
import { useResource } from '@/lib/boarding/client';
import type { IDog } from '@/lib/boarding/model';
import { useUserContext, useLanguage } from '@/lib/context/userContext';
import { Heading, Loaded, PrimaryLink, Detail } from '../common/Boarding';

export function DogList({ dogs }: { dogs: IDog[] }) {
  const { t, lang } = useLanguage();
  return dogs.length ? (
    <div className='cards'>
      {dogs.map((dog) => (
        <Link className='dogCard' href={'/app/dogs/' + dog.id} key={dog.id}>
          <span className='petIcon'>
            <PetsRounded />
          </span>
          <div>
            <b dir='auto'>{dog.dogName}</b>
            <p dir='auto'>
              {dog.dogBread} · {dogAgeLabel(dog, lang)}
            </p>
          </div>
        </Link>
      ))}
    </div>
  ) : (
    <div className='empty'>
      <PetsRounded />
      <h2>{t('noDogs')}</h2>
      <p>{t('noDogsHelp')}</p>
    </div>
  );
}
export function DogDetails({ dog }: { dog: IDog }) {
  const { t, lang } = useLanguage();
  return (
    <article className='care'>
      <h3 dir='auto'>{dog.dogName}</h3>
      <p dir='auto'>
        {[dog.dogBread, dogAgeLabel(dog, lang), dog.dogGender && t(dog.dogGender)]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <dl>
        {(
          [
            'dogPhysicalDescription',
            'feeding',
            'feedingFrequency',
            'feedingAmount',
            'treats',
            'grooming',
            'care',
          ] as const
        ).map((key) => (
          <Detail label={key} key={key}>
            {dog[key]}
          </Detail>
        ))}
      </dl>
    </article>
  );
}
export default function Dogs() {
  const { user, t } = useUserContext();
  const resource = useResource<IDog[]>(user, 'dogs');
  return (
    <>
      <Heading title='dogs'>
        <PrimaryLink href='/app/dogs/new'>
          <AddRounded />
          {t('addDog')}
        </PrimaryLink>
      </Heading>
      <Loaded resource={resource}>{(dogs) => <DogList dogs={dogs} />}</Loaded>
    </>
  );
}
