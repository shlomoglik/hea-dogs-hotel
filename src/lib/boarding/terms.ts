import { z } from 'zod';
import {
  acceptance,
  agreementRef,
  agreementText,
  language,
  type ICopy,
} from './agreement';
import type { ILocale } from './dates';

// Opaque Firestore update times. A missing draft or policy has no revision.
const revision = z
  .string()
  .regex(/^\d{1,12}:\d{1,9}$/)
  .nullable();
export const draftFields = z.strictObject({
  version: agreementRef.shape.version,
  text: agreementText.refine((value) => !/[\uD800-\uDFFF]/u.test(value)),
});
const draftState = { draftRevision: revision, policyRevision: revision };
export const changeTerms = z.discriminatedUnion('action', [
  draftFields.extend({
    action: z.literal('saveDraft'),
    locale: language,
    ...draftState,
  }),
  acceptance.extend({ action: z.literal('activate'), ...draftState }),
  z.strictObject({
    action: z.literal('setRequired'),
    required: z.boolean(),
    policyRevision: revision,
  }),
]);

export type ITermsChange = z.output<typeof changeTerms>;
export type ITermDraft = ICopy & { revision: string };
type IPin = z.output<typeof agreementRef>;
type ISnapshot = {
  active: Partial<Record<ILocale, IPin>>;
  required: boolean;
  draft: IPin | null;
};
export type ITermEvent = {
  id: string;
  actorId: string;
  at: string;
  action: ITermsChange['action'];
  locale: ILocale | 'both';
  before: ISnapshot;
  after: ISnapshot;
};
export type ITermsEditor = {
  canEdit: boolean;
  canSetPolicy: boolean;
  canPublish: boolean;
  policyRevision: string | null;
  required: boolean;
  active: Record<ILocale, ICopy | null>;
  drafts: Record<ILocale, ITermDraft | null>;
  history: ITermEvent[];
};
