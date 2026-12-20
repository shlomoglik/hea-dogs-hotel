import { useRouter } from 'next/router';
import { Heading } from '../../common/Boarding';
import DogForm from '../DogForm';
export default function NewDogPage() {
  const router = useRouter();
  return (
    <div className='narrow'>
      <Heading title='addDog' />
      <DogForm
        browseBreeds
        onSaved={async () => {
          await router.push('/app/dogs');
        }}
      />
    </div>
  );
}
