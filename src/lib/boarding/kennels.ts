import { z } from 'zod';
import { keySchema, revisionSchema } from './model';

export const kennelSizes = ['S', 'M', 'L', 'XL'] as const;
const fields = {
  label: z
    .string()
    .normalize('NFKC')
    .trim()
    .overwrite((value) => value.replace(/\s+/gu, ' '))
    .min(1)
    .max(60)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u),
  size: z.enum(kennelSizes),
  capacity: z.number().int().positive(),
};
const identity = { id: keySchema, revision: revisionSchema.positive() };
export const kennelSchema = z.strictObject({
  ...identity,
  ...fields,
  archived: z.boolean(),
});
export type IKennel = z.infer<typeof kennelSchema>;
export const kennelCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), ...fields }),
  z.strictObject({ action: z.literal('edit'), ...identity, ...fields }),
  z.strictObject({ action: z.enum(['archive', 'restore']), ...identity }),
]);
export const labelKey = (label: string) =>
  label.toUpperCase().normalize('NFKC');
const order = new Intl.Collator('he', { numeric: true, sensitivity: 'base' });
export function compareKennels(a: IKennel, b: IKennel) {
  return order.compare(a.label, b.label) || a.id.localeCompare(b.id);
}
