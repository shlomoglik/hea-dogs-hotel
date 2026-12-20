import { FieldValue } from 'firebase-admin/firestore';
import { endpoint } from '@/lib/api/endpoint';
import { dogsFor, readDog } from '@/lib/api/records';
import { checkRevision, keySchema, revisionSchema } from '@/lib/boarding/model';
import { dogWithBreedSchema } from '@/lib/boarding/breedSelection';
import {
  captureBreedSuggestions,
  breedSuggestion,
  validateBreedSelection,
} from '@/lib/api/breedSuggestions';
import { saveDogOnce } from '@/lib/api/dogSave';

export default endpoint(
  'PATCH',
  'signedIn',
  dogWithBreedSchema.extend({ dogId: keySchema, revision: revisionSchema }),
  async (context, input) => {
    const { db, actor, request } = context;
    const ref = dogsFor(db, actor.uid).doc(input.dogId);
    validateBreedSelection(input.dogBread, input.breedSelection);
    return saveDogOnce(
      context,
      'update',
      request.headers['idempotency-key'],
      input,
      async (tx) => {
        const dog = readDog(await tx.get(ref));
        checkRevision(input.revision, dog.revision);
        const sameBreed =
          typeof dog.dogBread === 'string' &&
          input.dogBread === dog.dogBread.trim();
        if (!sameBreed) {
          await captureBreedSuggestions(tx, db, actor.uid, [
            breedSuggestion(input.dogBread, input.breedSelection),
          ]);
        }
        tx.update(ref, {
          ...input,
          dogBread: sameBreed ? dog.dogBread : input.dogBread,
          breedSelection:
            input.breedSelection ??
            (sameBreed
              ? (dog.breedSelection ?? FieldValue.delete())
              : FieldValue.delete()),
          revision: dog.revision + 1,
        });
        return { id: ref.id };
      },
    );
  },
);
