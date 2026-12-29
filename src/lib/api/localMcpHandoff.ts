import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { BoardingError, keySchema } from '../boarding/model';
import { localMcpClient, mcpScopeSelection } from '../boarding/mcpConnections';
import type { mcpHandoffAction } from '../boarding/mcpHandoff';
import {
  connectionRecords,
  localMcpConnectionsEnabled,
  requireLocalMcpCustomer,
} from './localMcpConnections';
import type { ICustomerContext } from './endpoint';

export const syntheticEmail = z
  .email()
  .refine((email) => email.endsWith('@example.test'));

const recordSchema = z.strictObject({
  email: syntheticEmail,
  expectedUid: keySchema.nullable(),
  uid: keySchema.nullable(),
  expires: z.number().int().nonnegative(),
  scopes: mcpScopeSelection,
  state: z.enum(['open', 'claimed', 'declined']),
});

export function localHandoffs(db: Firestore) {
  if (!localMcpConnectionsEnabled()) throw new BoardingError('notFound', 404);
  return db.collection('localMcpHandoffs');
}

export async function readLocalHandoff(ref: DocumentReference) {
  const parsed = recordSchema.safeParse((await ref.get()).data());
  return parsed.success ? parsed.data : null;
}

export async function finishLocalHandoff(
  { db, actor }: ICustomerContext,
  { id, action }: z.output<typeof mcpHandoffAction>,
) {
  const ref = localHandoffs(db).doc(id);
  let outcome = 'denied';
  try {
    const account = await requireLocalMcpCustomer(actor);
    await db.runTransaction(async (transaction) => {
      const parsed = recordSchema.safeParse(
        (await transaction.get(ref)).data(),
      );
      if (
        !parsed.success ||
        parsed.data.email !== account.email?.toLowerCase() ||
        (parsed.data.expectedUid && parsed.data.expectedUid !== actor.uid)
      )
        throw new BoardingError('notFound', 404);
      const record = parsed.data;
      if (record.state !== 'open' || record.expires <= Date.now())
        throw new BoardingError('conflict', 409);
      if (action === 'claim') {
        transaction.create(connectionRecords(db, actor.uid).doc(id), {
          client: localMcpClient,
          scopes: record.scopes,
          expires: record.expires,
          state: 'pending',
        });
      }
      transaction.update(ref, {
        uid: actor.uid,
        state: action === 'claim' ? 'claimed' : 'declined',
      });
    });
    outcome = 'accepted';
    return { ok: true };
  } finally {
    console.info(
      JSON.stringify({
        at: new Date().toISOString(),
        actor: actor.uid,
        client: localMcpClient,
        action: action === 'claim' ? 'claim_handoff' : 'decline_handoff',
        target: createHash('sha256').update(id).digest('hex').slice(0, 16),
        outcome,
      }),
    );
  }
}

export async function removeLocalHandoff(
  db: Firestore,
  ref: DocumentReference,
) {
  await db.runTransaction(async (transaction) => {
    const parsed = recordSchema.safeParse((await transaction.get(ref)).data());
    if (parsed.success && parsed.data.state === 'claimed' && parsed.data.uid)
      transaction.delete(connectionRecords(db, parsed.data.uid).doc(ref.id));
    transaction.delete(ref);
  });
}
