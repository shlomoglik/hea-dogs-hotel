import { z } from 'zod';
import type { ILocale } from './dates';

export const language = z.enum(['he', 'en']);
export const agreementRef = z.strictObject({
  version: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export const agreementText = z
  .string()
  .max(100000)
  .refine((value) => !!value.trim());

export const acceptance = agreementRef.extend({ locale: language });
export const evidence = acceptance.extend({ at: z.iso.datetime() });
export type IAcceptance = z.output<typeof acceptance>;
export type IEvidence = z.output<typeof evidence>;
export type ICopy = IAcceptance & { text: string };
export type IOffer = { required: boolean; copy: ICopy | null };
export type IAgreementSummary = {
  required: boolean;
  active: Record<ILocale, string | null>;
};

export function matchesCopy(
  copy: ICopy | null | undefined,
  response?: IAcceptance,
) {
  return !!(
    response &&
    copy &&
    response.locale === copy.locale &&
    response.version === copy.version &&
    response.digest === copy.digest
  );
}
