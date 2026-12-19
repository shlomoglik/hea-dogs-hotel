import {
  FieldValue,
  type DocumentReference,
  type Transaction,
} from 'firebase-admin/firestore';
import type { ILocale } from '../boarding/dates';
import type { IStatus } from '../boarding/model';
import { demoProject } from '../firebase/target';

// Both transitions are one-way. The booking path scopes the key to its owner.
// Only write an intent here. Firestore can rerun or abort the transaction.
export async function queueBookingEmail(
  tx: Transaction,
  booking: DocumentReference,
  status: IStatus,
  revision: number,
  locale: ILocale = 'he',
) {
  if (
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== demoProject ||
    (status !== 'send_for_confirmation' && status !== 'confirmed')
  )
    return;

  const outbox = booking.collection('bookingEmails');
  const approval = status === 'confirmed';
  if (approval) {
    // The customer selected the language, independently of the reviewer.
    const receipt = await tx.get(outbox.doc('receipt'));
    locale = receipt.get('locale') === 'en' ? 'en' : 'he';
  }
  const job = outbox.doc(approval ? 'approval' : 'receipt');
  tx.create(job, {
    mode: 'preview',
    state: 'pending',
    attempts: 0,
    createdAt: FieldValue.serverTimestamp(),
    revision,
    locale,
  });
  return job;
}
