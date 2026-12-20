import { dogWithBreedSchema } from './breedSelection';
import { dogAgeDeclarationSchema } from './dogAge';

export const dogProfileWriteSchema = dogWithBreedSchema.extend({
  dogAge: dogWithBreedSchema.shape.dogAge.optional(),
  ageDeclaration: dogAgeDeclarationSchema.optional(),
});

export function hasDogAge(input: {
  dogAge?: string;
  ageDeclaration?: unknown;
}) {
  return !!(input.dogAge || input.ageDeclaration);
}
