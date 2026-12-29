import { createHash } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import type { DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import admin from '../../src/lib/firebase/admin';

type Payload = Record<string, unknown> & {
  exp?: number;
  grantId?: string;
  uid?: string;
  userCode?: string;
  consumed?: number;
};

type Stored = {
  payload: string;
  expiresAt: Timestamp | null;
  grantKey: string | null;
  consumed: number | null;
};

const key = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export function firestoreIssuerAdapter({
  namespace,
  replayError,
  now = Date.now,
}: {
  namespace: string;
  replayError: () => Error;
  now?: () => number;
}) {
  if (
    process.env.HEA_LOCAL_OIDC_PERSISTENCE !== '1' ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== 'demo-hea-boarding' ||
    process.env.GCLOUD_PROJECT !== 'demo-hea-boarding' ||
    process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8180' ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' ||
    !/^local-[a-z0-9-]{1,64}$/.test(namespace)
  )
    throw new Error(
      'Issuer persistence requires an explicit isolated emulator namespace',
    );

  const db = admin.firestore();
  const root = db.collection('privateOidcIssuers').doc(namespace);
  const records = root.collection('records');
  const revoked = root.collection('revokedGrants');

  function live(snap: DocumentSnapshot) {
    const record = snap.data() as Stored | undefined;
    if (
      !record ||
      (record.expiresAt !== null && record.expiresAt.toMillis() <= now())
    )
      return undefined;
    return record;
  }

  async function activeGrant(
    transaction: Transaction,
    grantKey: string | null,
    requireGrant: boolean,
  ) {
    if (!grantKey) return true;
    if ((await transaction.get(revoked.doc(grantKey))).exists) return false;
    return (
      !requireGrant || !!live(await transaction.get(records.doc(grantKey)))
    );
  }

  async function revoke(grantId: string) {
    const grantKey = key('Grant', grantId);
    // Commit the barrier before deleting anything. Reads and writes check it
    // in the same transaction as the record, so cleanup can be slow or retried.
    await revoked.doc(grantKey).set({ revokedAt: Timestamp.fromMillis(now()) });
    const matching = records.where('grantKey', '==', grantKey).limit(100);
    for (;;) {
      const page = await matching.get();
      if (page.empty) break;
      const batch = db.batch();
      for (const doc of page.docs) batch.delete(doc.ref);
      await batch.commit();
    }
  }

  return (model: string) => {
    if (!/^[A-Z][A-Za-z]{0,60}$/.test(model))
      throw new Error('Invalid issuer model');
    const dependent = model !== 'Grant';
    const ref = (id: string) => records.doc(key(model, id));
    async function read(transaction: Transaction, snap: DocumentSnapshot) {
      const record = live(snap);
      if (
        !record ||
        !(await activeGrant(transaction, record.grantKey, dependent))
      )
        return undefined;
      const payload = JSON.parse(record.payload) as Payload;
      if (record.consumed !== null) payload.consumed = record.consumed;
      return payload;
    }

    async function lookup(field: 'uidKey' | 'userCodeKey', value: string) {
      return db.runTransaction(async (transaction) => {
        const matches = await transaction.get(
          records.where(field, '==', key(model, value)).limit(2),
        );
        if (matches.size !== 1) return undefined;
        return read(transaction, matches.docs[0]);
      });
    }

    return {
      async upsert(id: string, payload: Payload, expiresIn?: number) {
        if (
          (expiresIn !== undefined && !Number.isFinite(expiresIn)) ||
          (payload.exp !== undefined && !Number.isFinite(payload.exp))
        )
          throw new Error('Invalid issuer expiration');
        const doc = ref(id);
        const grantId = model === 'Grant' ? id : payload.grantId;
        const grantKey = grantId ? key('Grant', grantId) : null;
        const deadline = Math.min(
          expiresIn === undefined ? Infinity : now() + expiresIn * 1000,
          payload.exp === undefined ? Infinity : payload.exp * 1000,
        );
        if (Number.isNaN(deadline) || deadline <= now())
          throw new Error('Invalid issuer expiration');
        const expiresAt =
          deadline === Infinity ? null : Timestamp.fromMillis(deadline);
        await db.runTransaction(async (transaction) => {
          const snap = await transaction.get(doc);
          const previous = snap.data() as Stored | undefined;
          if (!(await activeGrant(transaction, grantKey, dependent)))
            throw replayError();
          if (previous && previous.grantKey !== grantKey)
            throw new Error('Issuer grant changed');
          if (model === 'ReplayDetection' && live(snap)) throw replayError();
          transaction.set(doc, {
            payload: JSON.stringify(payload),
            expiresAt,
            grantKey,
            uidKey: payload.uid ? key(model, payload.uid) : null,
            userCodeKey: payload.userCode ? key(model, payload.userCode) : null,
            consumed: previous?.consumed ?? payload.consumed ?? null,
          });
        });
      },
      async find(id: string) {
        return db.runTransaction(async (transaction) =>
          read(transaction, await transaction.get(ref(id))),
        );
      },
      findByUid: (uid: string) => lookup('uidKey', uid),
      findByUserCode: (code: string) => lookup('userCodeKey', code),
      async consume(id: string) {
        const doc = ref(id);
        const consumed = await db.runTransaction(async (transaction) => {
          const record = live(await transaction.get(doc));
          if (
            !record ||
            !(await activeGrant(transaction, record.grantKey, dependent))
          )
            return false;
          if (record.consumed != null) {
            // A concurrent redemption can pass the provider's first read
            // before another worker commits consumption. Close the family
            // here as well as on the provider's ordinary replay path.
            if (model === 'RefreshToken' && record.grantKey)
              transaction.set(revoked.doc(record.grantKey), {
                revokedAt: Timestamp.fromMillis(now()),
              });
            return false;
          }
          transaction.update(doc, { consumed: Math.floor(now() / 1000) });
          return true;
        });
        if (!consumed) throw replayError();
      },
      async destroy(id: string) {
        if (model === 'Grant') await revoke(id);
        else await ref(id).delete();
      },
      revokeByGrantId: revoke,
    };
  };
}
