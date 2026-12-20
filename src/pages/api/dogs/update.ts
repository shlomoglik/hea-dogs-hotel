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
      // The input schema trims text. Preserve the saved spelling and spacing
      // when an edit does not change the validated breed value.
      const dogBread =
        typeof dog.dogBread === 'string' &&
        input.dogBread === dog.dogBread.trim()
          ? dog.dogBread
          : input.dogBread;
      tx.update(ref, { ...input, dogBread, revision: dog.revision + 1 });
    });
    return { id: ref.id };
  },
);
