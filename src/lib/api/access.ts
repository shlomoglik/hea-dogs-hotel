import {
  FieldValue,
  type Firestore,
  type Transaction,
  type DocumentSnapshot,
} from 'firebase-admin/firestore';
import { z } from 'zod';
import {
  capabilities,
  needs,
  type Access,
  type Directory,
} from '../boarding/access';
import { BoardingError, keySchema } from '../boarding/model';
import admin from '../firebase/admin';
import { bootstrapIds } from '../firebase/target';

export const admins = () =>
  bootstrapIds(process.env).filter((uid) => keySchema.safeParse(uid).success);
const assignment = z.strictObject({
  revision: z.int().nonnegative(),
  capabilities: z
    .array(z.enum(capabilities))
    .max(capabilities.length)
    .refine(
      (keys) =>
        new Set(keys).size === keys.length &&
        keys.every((k) => !needs[k] || keys.includes(needs[k])),
    ),
});
export const changeAccess = assignment.extend({ uid: keySchema });
const grants = (db: Firestore) => db.collection('applicationGrants');
function read(doc: DocumentSnapshot) {
  return doc.exists
    ? assignment.parse(doc.data())
    : { revision: 0, capabilities: [] };
}
function effective(uid: string, keys: Access['capabilities']): Access {
  if (admins().includes(uid))
    return { role: 'admin', capabilities: [...capabilities] };
  return {
    role: keys.includes('deskRead') ? 'staff' : 'customer',
    capabilities: keys,
  };
}
export async function resolveAccess(
  db: Firestore,
  uid: string,
  tx?: Transaction,
) {
  if (admins().includes(uid)) return effective(uid, []);
  const ref = grants(db).doc(keySchema.parse(uid));
  return effective(
    uid,
    read(await (tx ? tx.get(ref) : ref.get())).capabilities,
  );
}

export const listInput = z.strictObject({
  cursor: z.string().min(1).max(2048).optional(),
  q: z.string().trim().max(160).default(''),
});
export async function listAccounts(
  { db }: { db: Firestore },
  { cursor, q }: z.output<typeof listInput>,
): Promise<Directory> {
  const auth = admin.auth();
  // Resolve an exact address directly even when the directory spans many pages.
  const page = z.email().safeParse(q).success
    ? {
        users: (await auth.getUsers([{ email: q }])).users,
        pageToken: undefined,
      }
    : await auth.listUsers(25, cursor);
  const users = page.users.filter(
    (u) =>
      [u.email, u.displayName].some((s) =>
        s?.toLowerCase().includes(q.toLowerCase()),
      ) || !q,
  );
  const refs = users
    .filter(
      (u) => keySchema.safeParse(u.uid).success && !admins().includes(u.uid),
    )
    .map((u) => grants(db).doc(u.uid));
  const records = new Map(
    (refs.length ? await db.getAll(...refs) : []).map((d) => [d.id, read(d)]),
  );
  return {
    next: page.pageToken,
    items: users.map(({ uid, email, displayName, disabled }) => {
      const record = records.get(uid);
      return {
        uid,
        email: email ?? '',
        name: displayName ?? '',
        disabled,
        supported: keySchema.safeParse(uid).success,
        revision: record?.revision ?? 0,
        ...effective(uid, record?.capabilities ?? []),
      };
    }),
  };
}
export async function assign(
  { db, actor }: { db: Firestore; actor: { uid: string } },
  input: z.output<typeof changeAccess>,
) {
  const { uid, revision, capabilities: requested } = changeAccess.parse(input);
  if (
    !admins().includes(actor.uid) ||
    admins().includes(uid) ||
    actor.uid === uid
  )
    throw new BoardingError('forbidden', 403);
  const user = await admin.auth().getUser(uid);
  if (user.disabled && requested.length)
    throw new BoardingError('forbidden', 403);
  const target = grants(db).doc(uid);
  const after = capabilities.filter((k) => requested.includes(k));
  return db.runTransaction(async (tx) => {
    const before = read(await tx.get(target));
    if (before.revision !== revision) throw new BoardingError('conflict', 409);
    if (
      before.capabilities.length === after.length &&
      before.capabilities.every((k) => after.includes(k))
    )
      return { revision };
    const next = { revision: revision + 1, capabilities: after };
    tx.set(target, next);
    tx.create(target.collection('audit').doc(String(next.revision)), {
      actorId: actor.uid,
      targetId: uid,
      before,
      after: next,
      action: after.length ? 'assign' : 'revoke',
      outcome: 'success',
      at: FieldValue.serverTimestamp(),
    });
    return { revision: next.revision };
  });
}
export async function notificationCandidates(db: Firestore) {
  const docs = await grants(db)
    .where('capabilities', 'array-contains', 'notifyReview')
    .get();
  return [...new Set([...admins(), ...docs.docs.map((d) => d.id)])];
}
