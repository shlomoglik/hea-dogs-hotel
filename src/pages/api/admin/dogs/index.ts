import { endpoint, empty } from '@/lib/api/endpoint';
import { ownerOf, readDog } from '@/lib/api/records';

export default endpoint('GET', 'staff', empty, async ({ db }) =>
  (await db.collectionGroup('dogs').get()).docs.map((doc) => ({
    ...readDog(doc),
    ownerId: ownerOf(doc),
  })),
);
