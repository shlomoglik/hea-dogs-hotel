import { endpoint } from '@/lib/api/endpoint';
import { dogsFor } from '@/lib/api/records';
import { declaredAge } from '@/lib/api/dogAgeWrite';
import {
  dogProfileWriteSchema,
  hasDogAge,
} from '@/lib/boarding/dogProfileWrite';
import { hotelDay } from '@/lib/boarding/dates';
import {
  captureBreedSuggestions,
  breedSuggestion,
  validateBreedSelection,
} from '@/lib/api/breedSuggestions';
import { saveDogOnce } from '@/lib/api/dogSave';

export default endpoint(
  'POST',
  'signedIn',
  dogProfileWriteSchema.refine(hasDogAge).array().min(1),
  async (context, input) => {
    const { db, actor, request } = context;
    const today = hotelDay();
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
        const ids = input.map(({ ageDeclaration, ...dog }) => {
          const age = ageDeclaration ? declaredAge(ageDeclaration, today) : {};
          const ref = dogsFor(db, actor.uid).doc();
          tx.create(ref, { ...dog, ...age, dogId: ref.id, revision: 1 });
          return ref.id;
        });
        return { ids };
      },
    );
  },
);
