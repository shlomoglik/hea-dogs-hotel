import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { z } from 'zod';
import admin from '../firebase/admin';
import { demoProject } from '../firebase/target';
import { keySchema } from '../boarding/model';
import { language } from '../boarding/agreement';
import { emailPreview } from './emailPreview';

const maxAttempts = 3;
const pending = z.object({
  mode: z.literal('preview'),
  state: z.enum(['pending', 'retry']),
  revision: z.number().int().positive(),
  locale: language,
  attempts: z.number().int().min(0).lt(maxAttempts),
});

// This fake inbox is the private job document itself. Accepting a preview
// and marking it complete are one Firestore write. No external I/O is safe
// inside a retried transaction.
export function fakeMailbox(
  to: string,
  preview: ReturnType<typeof emailPreview>,
) {
  if (!to.endsWith('@example.test'))
    throw new Error('Synthetic addresses only');
  return preview;
}

async function verifiedContact(uid: string) {
  try {
    const user = await admin.auth().getUser(uid);
    if (
      !user.disabled &&
      user.emailVerified &&
      user.email?.endsWith('@example.test') &&
      z.email().safeParse(user.email).success
    )
      return user.email;
    return null;
  } catch (error) {
    // A deleted account is permanent. A failed lookup can be tried again.
    return (error as { code?: string }).code === 'auth/user-not-found'
      ? null
      : undefined;
  }
}

export async function attemptPreview(
  job: DocumentReference,
  capture = fakeMailbox,
) {
  if (
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== demoProject ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' ||
    process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8180' ||
    job.firestore !== admin.firestore()
  )
    throw new Error('Preview mailbox requires both local emulators');

  const booking = job.parent.parent;
  const uid = booking?.parent.parent?.id;
  const kind = job.id;
  if (
    !booking ||
    !uid ||
    !keySchema.safeParse(uid).success ||
    !keySchema.safeParse(booking.id).success ||
    (kind !== 'receipt' && kind !== 'approval') ||
    job.path !==
      `workspace/${uid}/invitations/${booking.id}/bookingEmails/${kind}`
  )
    throw new Error('Invalid preview job');

  const queued = await job.get();
  const parsed = pending.safeParse(queued.data());
  if (!parsed.success || !queued.updateTime) return;
  const version = queued.updateTime;
  const { locale, revision, attempts } = parsed.data;
  const contact = await verifiedContact(uid);
  await job.firestore.runTransaction(async (tx) => {
    const [current, stay] = await tx.getAll(job, booking);
    // Another worker may already have completed or retried this attempt.
    if (!current.updateTime?.isEqual(version)) return;
    const attempted = {
      attempts: attempts + 1,
      attemptedAt: FieldValue.serverTimestamp(),
    };
    const expected =
      kind === 'approval' ? 'confirmed' : 'send_for_confirmation';
    if (
      !stay.exists ||
      stay.get('archived') ||
      stay.get('status') !== expected ||
      stay.get('revision') !== revision
    ) {
      tx.update(job, { ...attempted, state: 'superseded' });
      return;
    }
    if (
      contact === null ||
      !stay.get('email') ||
      (contact && contact !== stay.get('email'))
    ) {
      tx.update(job, { ...attempted, state: 'skipped' });
      return;
    }

    if (contact) {
      try {
        const message = emailPreview(
          kind,
          locale,
          booking.id,
          stay.get('startDate'),
          stay.get('endDate'),
        );
        const preview = capture(contact, message);
        tx.update(job, { ...attempted, state: 'previewed', preview });
        return;
      } catch {
        // Do not persist the exception, addresses, or SDK diagnostics.
      }
    }
    tx.update(job, {
      ...attempted,
      state: attempted.attempts < maxAttempts ? 'retry' : 'failed',
    });
  });
}

// Never turn an already committed booking into a failed API request. On a
// storage outage the pending job remains available to the recovery pass.
export async function afterCommit(job?: DocumentReference) {
  if (job) await attemptPreview(job).catch(() => {});
}
