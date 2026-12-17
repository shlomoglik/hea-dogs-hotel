import { z } from 'zod';
import { genders, keySchema } from '../../src/lib/boarding/model';
import { daySchema } from '../../src/lib/boarding/calendar';

const sourceKey = z
  .string()
  .min(1)
  .max(256)
  .refine((s) => s.trim() === s && !!s);
const codeMap = z.strictObject({
  status: z.record(
    z.string().min(1),
    z.enum(['open', 'approved', 'hotel_declined', 'owner_cancelled']),
  ),
  gender: z.record(z.string().min(1), z.enum(genders)),
});
const person = z.strictObject({
  key: sourceKey,
  uid: keySchema,
  email: z.email(),
  profileRow: sourceKey,
});
const dog = z.strictObject({
  key: sourceKey,
  id: keySchema,
  person: sourceKey,
  profileRow: sourceKey,
});
export const rowSchema = z.strictObject({
  sourceId: sourceKey,
  layout: z.enum(['current', 'historical']),
  cells: z.array(z.string()),
  person: sourceKey.optional(),
  dog: sourceKey.optional(),
  exclude: z.enum(['outside_scope', 'reviewed_duplicate', 'empty']).optional(),
});
export const sourceSchema = z.strictObject({
  asOf: daySchema,
  codes: codeMap,
  people: z.array(person),
  dogs: z.array(dog),
  rows: z.array(z.unknown()),
});
export type IRow = z.output<typeof rowSchema>;
export type IWorkbook = Omit<z.output<typeof sourceSchema>, 'rows'> & {
  rows: IRow[];
};
