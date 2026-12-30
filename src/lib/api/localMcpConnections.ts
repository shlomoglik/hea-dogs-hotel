import { z } from 'zod';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import admin from '../firebase/admin';
import { demoProject } from '../firebase/target';
import { BoardingError } from '../boarding/model';
import {
  localMcpClient,
  mcpScopeSelection,
  type McpConnection,
  type mcpConnectionChange,
} from '../boarding/mcpConnections';
import type { ICustomerContext } from './endpoint';
import { workspace } from './records';

export function localMcpConnectionsEnabled() {
  return (
    process.env.HEA_LOCAL_MCP_CONNECTIONS === '1' &&
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === demoProject &&
    process.env.GCLOUD_PROJECT === demoProject &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST === '127.0.0.1:9099' &&
    process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:8180' &&
    !process.env.HEA_RUNTIME_PROJECT &&
    !process.env.K_SERVICE
  );
}

export const localConnectionRecord = z.strictObject({
  client: z.literal(localMcpClient),
  scopes: mcpScopeSelection,
  expires: z.number().int().nonnegative(),
  state: z.enum(['pending', 'active', 'revoked']),
});
export type LocalConnectionRecord = z.output<typeof localConnectionRecord>;

export function connectionRecords(db: Firestore, uid: string) {
  if (!localMcpConnectionsEnabled()) throw new BoardingError('notFound', 404);
  return workspace(db, uid).collection('localMcpConnections');
}

export async function readConnection(ref: DocumentReference) {
  const parsed = localConnectionRecord.safeParse((await ref.get()).data());
  return parsed.success ? parsed.data : null;
}

export async function requireLocalMcpCustomer(
  actor: ICustomerContext['actor'],
) {
  if (!localMcpConnectionsEnabled()) throw new BoardingError('notFound', 404);
  if (actor.role !== 'customer' || actor.capabilities.length)
    throw new BoardingError('forbidden', 403);
  const account = await admin.auth().getUser(actor.uid);
  if (
    account.disabled ||
    !account.emailVerified ||
    !account.email?.endsWith('@example.test') ||
    account.email !== actor.email
  )
    throw new BoardingError('forbidden', 403);
  return account;
}

async function ownConnections({ db, actor }: ICustomerContext) {
  await requireLocalMcpCustomer(actor);
  return connectionRecords(db, actor.uid);
}

export async function listLocalConnections(context: ICustomerContext) {
  const records = await ownConnections(context);
  const snapshot = await records.orderBy('expires', 'desc').get();
  const now = Date.now();
  return snapshot.docs.flatMap((doc): McpConnection[] => {
    const parsed = localConnectionRecord.safeParse(doc.data());
    if (!parsed.success) return [];
    const record = parsed.data;
    return [
      {
        id: doc.id,
        ...record,
        state:
          record.state !== 'revoked' && record.expires <= now
            ? 'expired'
            : record.state,
      },
    ];
  });
}

export async function changeLocalConnection(
  context: ICustomerContext,
  change: z.output<typeof mcpConnectionChange>,
) {
  const records = await ownConnections(context);
  const ref = records.doc(change.id);
  await context.db.runTransaction(async (transaction) => {
    const parsed = localConnectionRecord.safeParse(
      (await transaction.get(ref)).data(),
    );
    if (!parsed.success) throw new BoardingError('notFound', 404);
    const record = parsed.data;
    if (change.action === 'revoke' && record.state === 'revoked') return;
    if (record.expires <= Date.now()) throw new BoardingError('conflict', 409);
    if (change.action === 'revoke') {
      transaction.update(ref, { state: 'revoked' });
      return;
    }
    if (record.state !== 'pending') throw new BoardingError('conflict', 409);
    if (change.scopes.some((scope) => !record.scopes.includes(scope)))
      throw new BoardingError('forbidden', 403);
    transaction.update(ref, { state: 'active', scopes: change.scopes });
  });
  return { ok: true };
}
