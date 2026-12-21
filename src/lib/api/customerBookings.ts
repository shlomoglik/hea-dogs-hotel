import { queueManagerNotification } from './managerNotifications';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { signalBookingChange } from './bookingSignals';
import { agreementForSubmission } from './agreements';
import { enforceDates } from './restrictions';
import { enforceHandoffHours } from './hours';
import { bookingEmail } from './bookingEmail';
import type { ICustomerContext } from './endpoint';
import {
  bookingsFor,
  dogsFor,
  ownedDogs,
  readBooking,
  readDog,
  readProfile,
  workspace,
} from './records';
import {
  BoardingError,
  keySchema,
  requestSchema,
  validateStay,
  type IBooking,
  type IRequest,
} from '../boarding/model';
import { hotelDay, type ILocale } from '../boarding/dates';

export async function listOwnDogs({ db, actor }: ICustomerContext) {
  return (await dogsFor(db, actor.uid).get()).docs.map(readDog);
}

export async function ownBookingStatus(
  { db, actor }: ICustomerContext,
  id: string,
) {
  const row = readBooking(
    await bookingsFor(db, actor.uid).doc(keySchema.parse(id)).get(),
  );
  return { id: row.id, status: row.status, revision: row.revision };
}

// An assistant can prepare a stay for the signed-in customer. Contact details
// come from the saved profile. Only the form can specify a submission or terms.
export const draftInput = requestSchema
  .pick({
    dogIds: true,
    startDate: true,
    endDate: true,
    sHour: true,
    eHour: true,
    notes: true,
  })
  .extend({ idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/) });
type ICommand =
  | { kind: 'form'; input: IRequest; locale?: ILocale; idempotencyKey?: string }
  | { kind: 'draft'; clientId: string; input: z.output<typeof draftInput> };

const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function saveNewBooking(
  { db, actor }: ICustomerContext,
  command: ICommand,
) {
  if (command.kind === 'draft' && actor.role !== 'customer')
    throw new BoardingError('forbidden', 403);
  const profile = workspace(db, actor.uid);
  const bookings = bookingsFor(db, actor.uid);
  const ref = bookings.doc();
  const retry =
    command.kind === 'draft'
      ? {
          receipt: profile
            .collection('draftRequests')
            .doc(digest([command.clientId, command.input.idempotencyKey])),
          fingerprint: digest(command.input),
        }
      : command.idempotencyKey
        ? {
            receipt: profile
              .collection('bookingRequests')
              .doc(digest(command.idempotencyKey)),
            fingerprint: digest([command.input, command.locale ?? 'he']),
          }
        : null;

  const email =
    command.kind === 'form'
      ? bookingEmail(ref, command.input.status, 1, command.locale)
      : undefined;
  const result = await db.runTransaction(async (tx) => {
    if (retry) {
      const existing = await tx.get(retry.receipt);
      if (existing.exists) {
        if (existing.get('fingerprint') !== retry.fingerprint)
          throw new BoardingError('conflict', 409);
        const booking = readBooking(
          await tx.get(
            bookings.doc(keySchema.parse(existing.get('bookingId'))),
          ),
        );
        return {
          id: booking.id,
          status: booking.status,
          revision: booking.revision,
          replay: true,
        };
      }
    }
    const saved = await tx.get(profile);
    let input: IRequest;
    if (command.kind === 'draft') {
      const { ownerName, identityNumber, phone } = readProfile(saved, actor);
      const { dogIds, startDate, endDate, sHour, eHour, notes } = command.input;
      const parsed = requestSchema.safeParse({
        ownerName,
        identityNumber,
        phone,
        dogIds,
        startDate,
        endDate,
        sHour,
        eHour,
        notes,
        status: 'draft',
      });
      if (!saved.exists || !parsed.success) throw new BoardingError('invalid');
      input = parsed.data;
    } else input = command.input;
    validateStay(input, hotelDay());
    const { dogIds, acknowledgement, ...fields } = input;
    if (fields.status !== 'draft') await enforceDates(tx, db, fields);
    const proof = await agreementForSubmission(
      tx,
      db,
      fields.status === 'draft',
      acknowledgement,
    );
    const dogs = await ownedDogs(tx, db, actor.uid, dogIds);
    if (fields.status !== 'draft') await enforceHandoffHours(tx, db, fields);
    const at = new Date().toISOString();
    const booking: IBooking = {
      ...fields,
      ...(proof ? { acknowledgement: proof } : {}),
      id: ref.id,
      ownerId: actor.uid,
      email: actor.email,
      dogs,
      revision: 1,
      createdAt: at,
      history: [{ at, status: fields.status }],
    };
    await email?.queue(tx);
    // Populate a new profile once. Later requests leave saved contact details alone.
    if (!saved.exists)
      tx.create(profile, {
        ownerName: input.ownerName,
        identityNumber: input.identityNumber,
        phone: input.phone,
        email: actor.email,
        revision: 1,
      });
    tx.create(ref, booking);
    queueManagerNotification(tx, ref, booking.status);
    signalBookingChange(tx, db, actor.uid, booking.status);
    if (retry)
      tx.create(retry.receipt, {
        bookingId: ref.id,
        fingerprint: retry.fingerprint,
      });
    return {
      id: ref.id,
      status: booking.status,
      revision: booking.revision,
      replay: false,
    };
  });
  if (!result.replay) await email?.afterCommit();
  return result;
}
