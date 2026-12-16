import { endpoint, empty } from '@/lib/api/endpoint';
import { dogsFor, readDog } from '@/lib/api/records';

export default endpoint('GET', 'signedIn', empty, async ({ db, actor }) =>
  (await dogsFor(db, actor.uid).get()).docs.map(readDog),
);
