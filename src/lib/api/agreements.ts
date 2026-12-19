import { createHash } from 'node:crypto';
import { z } from 'zod';
import type {
  DocumentSnapshot,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';
import { BoardingError } from '../boarding/model';
import type { ILocale } from '../boarding/dates';
import {
  agreementRef,
  agreementText,
  type IAcceptance,
  type IAgreementSummary,
  type IOffer,
  type ICopy,
  type IEvidence,
  matchesCopy,
} from '../boarding/agreement';

const selection = z.strictObject({
  required: z.boolean(),
  active: z.strictObject({
    he: agreementRef.optional(),
    en: agreementRef.optional(),
  }),
});
const approved = z.strictObject({
  approved: z.literal(true),
  approvedAt: z.iso.datetime(),
  text: agreementText,
});
export const agreementConfig = (db: Firestore) => db.doc('settings/agreements');

export function readPolicy(doc: DocumentSnapshot) {
  const parsed = selection.safeParse(
    doc.exists ? doc.data() : { required: false, active: {} },
  );
  if (!parsed.success) throw new BoardingError('unavailable', 503);
  return parsed.data;
}

async function policy(tx: Transaction, db: Firestore) {
  return readPolicy(await tx.get(agreementConfig(db)));
}

export function textDigest(text: string) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export async function approvedCopy(
  tx: Transaction,
  db: Firestore,
  { locale, version, digest }: IAcceptance,
): Promise<ICopy | null> {
  const doc = await tx.get(agreementConfig(db).collection(locale).doc(version));
  const parsed = approved.safeParse(doc.data());
  if (!parsed.success || textDigest(parsed.data.text) !== digest) return null;
  return { locale, version, digest, text: parsed.data.text };
}

export async function offerFor(
  tx: Transaction,
  db: Firestore,
  locale: ILocale,
): Promise<IOffer> {
  const { active, required } = await policy(tx, db);
  const pin = active[locale];
  return {
    required,
    copy: pin ? await approvedCopy(tx, db, { ...pin, locale }) : null,
  };
}

export async function agreementSummary(
  tx: Transaction,
  db: Firestore,
): Promise<IAgreementSummary> {
  const { active, required } = await policy(tx, db);
  async function version(locale: ILocale) {
    const pin = active[locale];
    return pin && (await approvedCopy(tx, db, { ...pin, locale }))
      ? pin.version
      : null;
  }
  return {
    required,
    active: { he: await version('he'), en: await version('en') },
  };
}

export async function agreementForSubmission(
  tx: Transaction,
  db: Firestore,
  draft: boolean,
  response?: IAcceptance,
): Promise<IEvidence | undefined> {
  if (draft) {
    if (response) throw new BoardingError('invalid');
    return undefined;
  }
  if (!response) {
    if ((await policy(tx, db)).required)
      throw new BoardingError('agreementRequired', 409);
    return undefined;
  }
  const { copy } = await offerFor(tx, db, response.locale);
  if (!matchesCopy(copy, response))
    throw new BoardingError('agreementChanged', 409);
  return { ...response, at: new Date().toISOString() };
}
