import {
  FieldValue,
  type DocumentReference,
  type Transaction,
} from 'firebase-admin/firestore';
import type { ILocale } from '../boarding/dates';
import type { IStatus } from '../boarding/model';
import { demoProject } from '../firebase/target';
import { attemptPreview } from './previewMailbox';

// Constructing a job has no side effects. Both transitions are one-way and
// the booking path scopes each key to its owner.
export function bookingEmail(
  booking: DocumentReference,
  status: IStatus,
  revision: number,
  language: ILocale = 'he',
) {
  if (
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== demoProject ||
    (status !== 'send_for_confirmation' && status !== 'confirmed')
  )
    return;

  const outbox = booking.collection('bookingEmails');
  const approval = status === 'confirmed';
  const job = outbox.doc(approval ? 'approval' : 'receipt');
  return {
    // Firestore can rerun this callback. Commit only a durable intent here.
    async queue(tx: Transaction) {
      let locale = language;
      if (approval) {
        // The customer's choice survives staff language changes.
        const receipt = await tx.get(outbox.doc('receipt'));
        locale = receipt.get('locale') === 'en' ? 'en' : 'he';
      }
      tx.create(job, {
        mode: 'preview',
        state: 'pending',
        attempts: 0,
        createdAt: FieldValue.serverTimestamp(),
        revision,
        locale,
      });
    },
    async afterCommit() {
      try {
        await attemptPreview(job);
      } catch {
        // The booking is already committed. On a storage outage the pending
        // job remains available to the separate recovery pass.
      }
    },
  };
}
