import {
  FieldValue,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { agreementRef, matchesCopy, type ICopy } from '../boarding/agreement';
import type { ILocale } from '../boarding/dates';
import { BoardingError } from '../boarding/model';
import {
  draftFields,
  type ITermDraft,
  type ITermEvent,
  type ITermsChange,
  type ITermsEditor,
} from '../boarding/terms';
import {
  agreementConfig,
  approvedCopy,
  readPolicy,
  textDigest,
} from './agreements';
import type { IActor } from './endpoint';
import { termsAccess } from './termsAccess';

type IContext = { db: Firestore; actor: IActor };
const draft = (db: Firestore, locale: ILocale) =>
  agreementConfig(db).collection('drafts').doc(locale);
const audit = (db: Firestore) => agreementConfig(db).collection('audit');
const storedDraft = draftFields.extend({ digest: agreementRef.shape.digest });

function revision(doc: DocumentSnapshot) {
  const stamp = doc.updateTime;
  return stamp ? stamp.seconds + ':' + stamp.nanoseconds : null;
}
function readDraft(doc: DocumentSnapshot, locale: ILocale): ITermDraft | null {
  if (!doc.exists) return null;
  const copy = storedDraft.parse(doc.data());
  const stamp = revision(doc);
  if (!stamp || textDigest(copy.text) !== copy.digest)
    throw new BoardingError('unavailable', 503);
  return { ...copy, locale, revision: stamp };
}
const pin = ({ version, digest }: Pick<ICopy, 'version' | 'digest'>) => ({
  version,
  digest,
});

async function copies(
  tx: Transaction,
  db: Firestore,
  { active }: ReturnType<typeof readPolicy>,
) {
  async function read(locale: ILocale) {
    const ref = active[locale];
    return ref ? approvedCopy(tx, db, { locale, ...ref }) : null;
  }
  return { he: await read('he'), en: await read('en') };
}

export async function getTermsEditor({
  db,
  actor,
}: IContext): Promise<ITermsEditor> {
  const rights = termsAccess(actor);
  return db.runTransaction(
    async (tx) => {
      const [settings, he, en] = await tx.getAll(
        agreementConfig(db),
        draft(db, 'he'),
        draft(db, 'en'),
      );
      const policy = readPolicy(settings);
      const events = await tx.get(audit(db).orderBy('at', 'desc').limit(20));
      return {
        ...rights,
        policyRevision: revision(settings),
        required: policy.required,
        active: await copies(tx, db, policy),
        drafts: { he: readDraft(he, 'he'), en: readDraft(en, 'en') },
        history: events.docs.map((event) => ({
          id: event.id,
          action: event.get('action'),
          locale: event.get('locale'),
          at: event.get('at').toDate().toISOString(),
          actorId: event.get('actorId'),
          before: event.get('before'),
          after: event.get('after'),
        })),
      };
    },
    { readOnly: true },
  );
}

export async function updateTerms(
  { db, actor }: IContext,
  input: ITermsChange,
) {
  const rights = termsAccess(actor);
  if (
    !(input.action === 'saveDraft'
      ? rights.canEdit
      : input.action === 'activate'
        ? rights.canPublish
        : rights.canSetPolicy)
  )
    throw new BoardingError('forbidden', 403);

  const config = agreementConfig(db);
  const event = audit(db).doc();
  const changed = await db.runTransaction(async (tx) => {
    const settings = await tx.get(config);
    if (revision(settings) !== input.policyRevision)
      throw new BoardingError('conflict', 409);
    const policy = readPolicy(settings);
    const before: ITermEvent['before'] = { ...policy, draft: null };
    const after = { ...before };

    if (input.action === 'setRequired') {
      if (policy.required === input.required)
        throw new BoardingError('conflict', 409);
      if (input.required) {
        const active = await copies(tx, db, policy);
        if (!active.he && !active.en)
          throw new BoardingError('agreementUnavailable', 409);
      }
      after.required = input.required;
      tx.update(config, { required: input.required });
    } else {
      const { locale, version } = input;
      const pending = draft(db, locale);
      const original = config.collection(locale).doc(version);
      const [working, frozen] = await tx.getAll(pending, original);
      if (revision(working) !== input.draftRevision)
        throw new BoardingError('conflict', 409);
      // Never replace a previous version, including one no longer active.
      if (frozen.exists || policy.active[locale]?.version === version)
        throw new BoardingError('versionInUse', 409);
      const saved = readDraft(working, locale);
      before.draft = saved && pin(saved);

      if (input.action === 'saveDraft') {
        if (saved?.version === version) {
          if (saved.text === input.text) return;
          throw new BoardingError('versionInUse', 409);
        }
        // Reserve abandoned names too, including drafts predating this registry.
        const names = config.collection('draftNames-' + locale);
        const name = names.doc(version);
        if ((await tx.get(name)).exists)
          throw new BoardingError('versionInUse', 409);
        tx.create(name, { used: true });
        if (saved) tx.set(names.doc(saved.version), { used: true });
        const next = { version, digest: textDigest(input.text) };
        after.draft = next;
        tx.set(pending, { ...next, text: input.text });
      } else {
        // Bind activation to the exact persisted preview. The request cannot
        // supply approved text, an approval time, another actor, or a policy.
        if (!saved || !matchesCopy(saved, input))
          throw new BoardingError('conflict', 409);
        after.active = { ...policy.active, [locale]: pin(saved) };
        tx.create(original, {
          approved: true,
          approvedAt: new Date().toISOString(),
          text: saved.text,
        });
        tx.set(config, { required: policy.required, active: after.active });
        tx.delete(pending);
      }
    }
    tx.create(event, {
      action: input.action,
      locale: input.action === 'setRequired' ? 'both' : input.locale,
      actorId: actor.uid,
      at: FieldValue.serverTimestamp(),
      before,
      after,
    });
    return true;
  });
  return { id: changed ? event.id : null };
}
