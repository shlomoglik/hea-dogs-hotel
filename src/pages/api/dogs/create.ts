import { endpoint } from '@/lib/api/endpoint';
import { dogsFor } from '@/lib/api/records';
import { dogWithBreedSchema } from '@/lib/boarding/breedSelection';
import {
  captureBreedSuggestions,
  breedSuggestion,
  validateBreedSelection,
} from '@/lib/api/breedSuggestions';
import { saveDogOnce } from '@/lib/api/dogSave';

export default endpoint(
  'POST',
  'signedIn',
  dogWithBreedSchema.array().min(1),
  async (context, input) => {
    const { db, actor, request } = context;
    const proposals = input.map(({ dogBread, breedSelection }) => {
      validateBreedSelection(dogBread, breedSelection);
      return breedSuggestion(dogBread, breedSelection);
    });
    return saveDogOnce(
      context,
      'create',
      request.headers['idempotency-key'],
      input,
      async (tx) => {
        await captureBreedSuggestions(tx, db, actor.uid, proposals);
        const ids = input.map((dog) => {
          const ref = dogsFor(db, actor.uid).doc();
          tx.create(ref, { ...dog, dogId: ref.id, revision: 1 });
          return ref.id;
        });
        return { ids };
      },
    );
  },
);
