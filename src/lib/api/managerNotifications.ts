import { createHash } from 'node:crypto';
import {
  FieldValue,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { z } from 'zod';
import admin from '../firebase/admin';
import { demoProject } from '../firebase/target';
import { BoardingError, type IStatus } from '../boarding/model';
import { notificationCandidates, resolveAccess } from './access';
import { readBooking } from './records';

const jobs = (db: Firestore) => db.collection('managerNotificationJobs');
export const managerPreference = (db: Firestore, uid: string) =>
  db.collection('managerNotificationPreferences').doc(uid);
const inbox = (job: DocumentReference, uid: string) =>
  job.collection('simulatedInbox').doc(uid);

function localOnly() {
  return (
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === demoProject &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST === '127.0.0.1:9099' &&
    process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:8180'
  );
}

export function requireLocalNotifications() {
  if (!localOnly()) throw new BoardingError('unavailable', 503);
}

export function queueManagerNotification(
  tx: Transaction,
  booking: DocumentReference,
  status: IStatus,
) {
  if (!localOnly() || status !== 'send_for_confirmation') return;
  const id = createHash('sha256').update(booking.path).digest('hex');
  tx.create(jobs(booking.firestore).doc(id), {
    bookingPath: booking.path,
    state: 'pending',
  });
}

export const notificationId = z.string().regex(/^[a-f0-9]{64}$/);
const bookingPath = z
  .string()
  .regex(
    /^workspace\/[A-Za-z0-9_-]{1,128}\/invitations\/[A-Za-z0-9_-]{1,128}$/,
  );
type Preview = { kind: 'booking-submitted'; path: string };

// Only a routing ID is present. It does not grant access to the booking.
function preview(id: string): Preview {
  return {
    kind: 'booking-submitted',
    path:
      '/app/admin/settings/booking-notification?' + new URLSearchParams({ id }),
  };
}

export async function simulateManagerNotification(
  job: DocumentReference,
  buildPreview = preview,
) {
  requireLocalNotifications();
  const db = admin.firestore();
  if (job.firestore !== db || job.parent.path !== 'managerNotificationJobs')
    throw new BoardingError('invalid');
  const auth = admin.auth();
  const managers = await notificationCandidates(db);
  const qualified = new Set<string>();
  for (let i = 0; i < managers.length; i += 100) {
    const lookup = await auth.getUsers(
      managers.slice(i, i + 100).map((uid) => ({ uid })),
    );
    for (const user of lookup.users) {
      if (!user.disabled && user.email?.endsWith('@example.test'))
        qualified.add(user.uid);
    }
  }
  return db.runTransaction(async (tx) => {
    const stored = await tx.get(job);
    if (stored.get('state') !== 'pending') return;
    const uids = [...qualified];
    const preferences = uids.length
      ? await tx.getAll(...uids.map((uid) => managerPreference(db, uid)))
      : [];
    const access = await Promise.all(
      uids.map((uid) => resolveAccess(db, uid, tx)),
    );
    const recipients = uids.filter(
      (uid, i) =>
        access[i].capabilities.includes('notifyReview') &&
        preferences[i].get('enabled') === true,
    );
    if (recipients.length) {
      // Building the synthetic payload is pure. The inbox and audit are committed
      // atomically, so contention or an interrupted attempt cannot duplicate it.
      const payload = buildPreview(job.id);
      for (const uid of recipients) tx.create(inbox(job, uid), payload);
    }
    tx.update(job, {
      state: 'simulated',
      audit: { count: recipients.length, at: FieldValue.serverTimestamp() },
    });
  });
}

export async function runManagerNotificationPass() {
  requireLocalNotifications();
  const pending = await jobs(admin.firestore())
    .where('state', '==', 'pending')
    .limit(50)
    .get();
  let failures = 0;
  for (const job of pending.docs) {
    try {
      await simulateManagerNotification(job.ref);
    } catch {
      failures++;
    }
  }
  return { checked: pending.size, failures };
}

export async function readNotificationBooking(
  db: Firestore,
  uid: string,
  id: string,
) {
  requireLocalNotifications();
  const job = jobs(db).doc(id);
  const [stored, receipt] = await db.getAll(job, inbox(job, uid));
  if (stored.get('state') !== 'simulated' || !receipt.exists)
    throw new BoardingError('notFound', 404);
  const path = bookingPath.parse(stored.get('bookingPath'));
  return readBooking(await db.doc(path).get());
}
