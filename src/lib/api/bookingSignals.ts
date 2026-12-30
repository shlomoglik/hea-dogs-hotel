import {
  FieldValue,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { keySchema, type IStatus } from '../boarding/model';
import { customerSignal, reviewSignal } from '../boarding/signals';
import { reviewerIds } from '../firebase/target';

// Rules cannot read runtime environment variables. This private document can
// authorize a get on the queue marker only. It never authorizes an API call.
const reviewers = (db: Firestore) => db.doc('bookingSignalAccess/review');
const audience = () =>
  reviewerIds(process.env).filter((id) => keySchema.safeParse(id).success);

// A staff member may open an empty queue before the first request arrives.
// Bootstrap only the server-derived audience, without generating a change.
export async function prepareReviewWatch(db: Firestore) {
  const ref = reviewers(db);
  const uids = audience();
  await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).get('uids');
    if (
      !Array.isArray(current) ||
      current.length !== uids.length ||
      uids.some((id, i) => current[i] !== id)
    ) {
      tx.set(ref, { uids });
    }
  });
}

export function signalStaffChange(tx: Transaction, db: Firestore) {
  tx.set(reviewers(db), { uids: audience() });
  tx.set(db.doc(reviewSignal), { changedAt: FieldValue.serverTimestamp() });
}

export function signalBookingChange(
  tx: Transaction,
  db: Firestore,
  uid: string,
  next: IStatus,
  previous?: IStatus,
) {
  const marker = { changedAt: FieldValue.serverTimestamp() };
  tx.set(db.doc(customerSignal(uid)), marker);
  if (
    next === 'checked_in' ||
    next === 'done' ||
    next === 'send_for_confirmation' ||
    previous === 'send_for_confirmation'
  ) {
    // Publish current membership atomically with review and stay changes.
    signalStaffChange(tx, db);
  }
}
