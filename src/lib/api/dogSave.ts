import type { Transaction } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { BoardingError } from '../boarding/model';
import type { ICustomerContext } from './endpoint';
import { workspace } from './records';

/** Scope retry receipts to the authenticated account and the write operation. */
export function saveDogOnce<T extends { id: string } | { ids: string[] }>(
  { actor, db }: ICustomerContext,
  operation: 'create' | 'update',
  key: unknown,
  input: unknown,
  save: (tx: Transaction) => Promise<T>,
) {
  const requestId = z.uuid().optional().safeParse(key);
  if (!requestId.success) throw new BoardingError('invalid');
  const receipt = requestId.data
    ? workspace(db, actor.uid)
        .collection('dogSaveReceipts')
        .doc(operation + '-' + requestId.data)
    : null;
  const fingerprint = createHash('sha256')
    .update(JSON.stringify(input))
    .digest('hex');
  return db.runTransaction(async (tx) => {
    if (receipt) {
      const existing = await tx.get(receipt);
      if (existing.exists) {
        if (existing.get('fingerprint') !== fingerprint)
          throw new BoardingError('conflict', 409);
        return { result: existing.get('result') as T, replay: true };
      }
    }
    const result = await save(tx);
    if (receipt) tx.create(receipt, { fingerprint, result });
    return { result, replay: false };
  });
}
