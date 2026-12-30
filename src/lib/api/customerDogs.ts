import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { breedSelectionSchema } from '../boarding/breedSelection';
import { dogAgeEvidenceSchema } from '../boarding/dogAge';
import { hotelDay } from '../boarding/dates';
import { dogProfileWriteSchema, hasDogAge } from '../boarding/dogProfileWrite';
import { checkRevision, keySchema, revisionSchema } from '../boarding/model';
import {
  breedSuggestion,
  captureBreedSuggestions,
  validateBreedSelection,
} from './breedSuggestions';
import { declaredAge, updatedAge } from './dogAgeWrite';
import { saveDogOnce } from './dogSave';
import type { ICustomerContext } from './endpoint';
import { dogsFor, readDog } from './records';

export const dogCreateInput = dogProfileWriteSchema.refine(hasDogAge);
export const dogUpdateTarget = { dogId: keySchema, revision: revisionSchema };
export const dogUpdateInput = dogProfileWriteSchema
  .extend(dogUpdateTarget)
  .refine(hasDogAge);

type DogChange = Partial<z.output<typeof dogProfileWriteSchema>> &
  z.output<z.ZodObject<typeof dogUpdateTarget>>;

export function createOwnDogs(
  context: ICustomerContext,
  input: z.output<typeof dogCreateInput>[],
  requestKey: unknown,
) {
  const { db, actor } = context;
  const today = hotelDay();
  const proposals = input.map(({ dogBread, breedSelection }) => {
    validateBreedSelection(dogBread, breedSelection);
    return breedSuggestion(dogBread, breedSelection);
  });
  return saveDogOnce(context, 'create', requestKey, input, async (tx) => {
    await captureBreedSuggestions(tx, db, actor.uid, proposals);
    const ids = input.map(({ ageDeclaration, ...dog }) => {
      const age = ageDeclaration ? declaredAge(ageDeclaration, today) : {};
      const ref = dogsFor(db, actor.uid).doc();
      tx.create(ref, { ...dog, ...age, dogId: ref.id, revision: 1 });
      return ref.id;
    });
    return { ids };
  });
}

export function updateOwnDog(
  context: ICustomerContext,
  input: DogChange,
  requestKey: unknown,
) {
  const { db, actor } = context;
  const today = hotelDay();
  const ref = dogsFor(db, actor.uid).doc(input.dogId);
  const { ageDeclaration, dogAge, dogBread, breedSelection, ...fields } = input;
  if (dogBread !== undefined) validateBreedSelection(dogBread, breedSelection);
  return saveDogOnce(context, 'update', requestKey, input, async (tx) => {
    const dog = readDog(await tx.get(ref));
    checkRevision(input.revision, dog.revision);
    const changes = { ...fields, revision: dog.revision + 1 };
    if (dogBread !== undefined) {
      const sameBreed =
        typeof dog.dogBread === 'string' && dogBread === dog.dogBread.trim();
      if (!sameBreed) {
        await captureBreedSuggestions(tx, db, actor.uid, [
          breedSuggestion(dogBread, breedSelection),
        ]);
      }
      Object.assign(changes, {
        dogBread: sameBreed ? dog.dogBread : dogBread,
        breedSelection:
          breedSelection ??
          (sameBreed
            ? (dog.breedSelection ?? FieldValue.delete())
            : FieldValue.delete()),
      });
    }
    if (ageDeclaration !== undefined || dogAge !== undefined) {
      Object.assign(
        changes,
        updatedAge({ dogAge, ageDeclaration }, dog, today),
      );
    }
    tx.update(ref, changes);
    return { id: ref.id };
  });
}

const dogEditProfile = z.strictObject({
  id: keySchema,
  revision: revisionSchema,
  dogName: z.string(),
  dogBread: z.string(),
  dogGender: dogProfileWriteSchema.shape.dogGender.nullable(),
  breedSelection: breedSelectionSchema.nullable(),
  ageEvidence: dogAgeEvidenceSchema.nullable(),
});
export type DogEditProfile = z.output<typeof dogEditProfile>;

export async function getOwnDogEditProfile(
  { db, actor }: ICustomerContext,
  id: string,
): Promise<DogEditProfile> {
  const dog = readDog(
    await dogsFor(db, actor.uid).doc(keySchema.parse(id)).get(),
  );
  const gender = dogProfileWriteSchema.shape.dogGender.safeParse(dog.dogGender);
  return dogEditProfile.parse({
    id: dog.id,
    revision: dog.revision,
    dogName: dog.dogName,
    dogBread: dog.dogBread,
    dogGender: gender.success ? gender.data : null,
    breedSelection: dog.breedSelection ?? null,
    ageEvidence: dog.ageEvidence ?? null,
  });
}
