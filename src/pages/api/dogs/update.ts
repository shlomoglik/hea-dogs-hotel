import { endpoint } from '@/lib/api/endpoint';
import { dogsFor, readDog } from '@/lib/api/records';
import {
  checkRevision,
  dogSchema,
  keySchema,
  revisionSchema,
} from '@/lib/boarding/model';
export default endpoint(
  'PATCH',
  'signedIn',
  dogSchema.extend({ dogId: keySchema, revision: revisionSchema }),
  async ({ db, actor }, input) => {
    const ref = dogsFor(db, actor.uid).doc(input.dogId);
    await db.runTransaction(async (tx) => {
      const dog = readDog(await tx.get(ref));
      checkRevision(input.revision, dog.revision);
      tx.update(ref, { ...input, revision: dog.revision + 1 });
    });
    return { id: ref.id };
  },
);
