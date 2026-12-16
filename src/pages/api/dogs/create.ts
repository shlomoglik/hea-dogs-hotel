import { endpoint } from '@/lib/api/endpoint';
import { dogsFor } from '@/lib/api/records';
import { dogSchema } from '@/lib/boarding/model';

export default endpoint(
  'POST',
  'signedIn',
  dogSchema.array().min(1),
  async ({ db, actor }, input) => {
    const batch = db.batch();
    const ids = input.map((dog) => {
      const ref = dogsFor(db, actor.uid).doc();
      batch.create(ref, { ...dog, dogId: ref.id, revision: 1 });
      return ref.id;
    });
    await batch.commit();
    return { ids };
  },
);
