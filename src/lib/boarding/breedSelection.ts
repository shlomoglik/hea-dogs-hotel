import { z } from 'zod';
import { dogSchema } from './model';

export const breedSelectionSchema = z.discriminatedUnion('origin', [
  z.strictObject({
    origin: z.literal('catalog'),
    id: z
      .string()
      .max(80)
      .regex(/^(?:mixed|unknown|breed-[a-z0-9]+(?:-[a-z0-9]+)*)$/),
  }),
  z.strictObject({ origin: z.literal('manual') }),
]);

export type BreedSelection = z.output<typeof breedSelectionSchema>;
export const dogWithBreedSchema = dogSchema.extend({
  breedSelection: breedSelectionSchema.optional(),
});

export const manualBreedName = dogSchema.shape.dogBread.refine(
  (name) => /\p{Letter}/u.test(name) && !/[\p{Cc}\p{Cf}]/u.test(name),
);
