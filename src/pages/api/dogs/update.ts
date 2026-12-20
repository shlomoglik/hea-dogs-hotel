import { FieldValue } from 'firebase-admin/firestore';
import { endpoint } from '@/lib/api/endpoint';
import { dogsFor, readDog } from '@/lib/api/records';
import { checkRevision, keySchema, revisionSchema } from '@/lib/boarding/model';
import { updatedAge } from '@/lib/api/dogAgeWrite';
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
  'PATCH',
  'signedIn',
  dogProfileWriteSchema
    .extend({ dogId: keySchema, revision: revisionSchema })
    .refine(hasDogAge),
  async (context, input) => {
    const { db, actor, request } = context;
    const today = hotelDay();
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
        const { ageDeclaration, ...fields } = input;
        tx.update(ref, {
          ...fields,
          ...updatedAge({ dogAge: input.dogAge, ageDeclaration }, dog, today),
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
