import { queueManagerNotification } from './managerNotifications';
import { FieldValue } from 'firebase-admin/firestore';
import { agreementForSubmission } from './agreements';
import { acceptance, language } from '../boarding/agreement';
import { enforceDates } from './restrictions';
import { enforceHandoffHours } from './hours';
import { z } from 'zod';
import { endpoint } from './endpoint';
import { signalBookingChange } from './bookingSignals';
import { saveNewBooking } from './customerBookings';
import { bookingEmail } from './bookingEmail';
import { bookingsFor, ownedDogs, readBooking } from './records';
import {
  BoardingError,
  checkRevision,
  keySchema,
  requestSchema,
  revisionSchema,
  statuses,
  transitions,
  validateStay,
} from '../boarding/model';
import { hotelDay } from '../boarding/dates';

const locale = language.optional();
const existing = z.strictObject({ id: keySchema, revision: revisionSchema });

export const createBooking = endpoint(
  'POST',
  'signedIn',
  requestSchema.extend({ locale, idempotencyKey: z.uuid().optional() }),
  async (context, { locale, idempotencyKey, ...input }) => {
    const { id } = await saveNewBooking(context, {
      kind: 'form',
      input,
      locale,
      idempotencyKey,
    });
    return { id };
  },
);

export const editBooking = endpoint(
  'PATCH',
  'signedIn',
  requestSchema.extend({ ...existing.shape, locale }),
  async ({ db, actor }, input) => {
    const { id, revision, dogIds, acknowledgement, locale, ...fields } = input;
    validateStay(fields, hotelDay());
    const ref = bookingsFor(db, actor.uid).doc(id);
    const email = bookingEmail(ref, fields.status, revision + 1, locale);
    await db.runTransaction(async (tx) => {
      const old = readBooking(await tx.get(ref));
      checkRevision(revision, old.revision);
      if (old.archived || old.status !== 'draft')
        throw new BoardingError('invalidState', 409);
      if (fields.status !== 'draft') await enforceDates(tx, db, fields);
      const proof = await agreementForSubmission(
        tx,
        db,
        fields.status === 'draft',
        acknowledgement,
      );
      const dogs = await ownedDogs(tx, db, actor.uid, dogIds);
      if (fields.status !== 'draft') await enforceHandoffHours(tx, db, fields);
      const history =
        old.status === fields.status
          ? old.history
          : [
              ...old.history,
              { status: fields.status, at: new Date().toISOString() },
            ];
      await email?.queue(tx);
      tx.update(ref, {
        ...fields,
        // Never carry a stray field from a draft into a submitted booking.
        acknowledgement: proof ?? FieldValue.delete(),
        ownerId: actor.uid,
        email: actor.email,
        revision: revision + 1,
        dogs,
        history,
      });
      queueManagerNotification(tx, ref, fields.status);
      signalBookingChange(tx, db, actor.uid, fields.status, old.status);
    });
    await email?.afterCommit();
    return { id };
  },
);

const actionSchema = existing.extend({
  status: z.enum(statuses),
  ownerId: keySchema.optional(),
  acknowledgement: acceptance.optional(),
  locale,
});
import { decisionKey } from '../boarding/access';
export function changeStatus(asStaff: boolean) {
  return endpoint(
    'PATCH',
    asStaff ? 'deskRead' : 'signedIn',
    actionSchema,
    async (
      { db, actor },
      { id, revision, status, ownerId, acknowledgement, locale },
    ) => {
      if (asStaff && !actor.capabilities.includes(decisionKey(status)))
        throw new BoardingError('forbidden', 403);
      if (asStaff && (acknowledgement || locale))
        throw new BoardingError('invalid');
      if (asStaff ? !ownerId : ownerId !== undefined)
        throw new BoardingError('invalid');
      const ref = bookingsFor(db, ownerId ?? actor.uid).doc(id);
      const email = bookingEmail(ref, status, revision + 1, locale);
      await db.runTransaction(async (tx) => {
        const old = readBooking(await tx.get(ref));
        checkRevision(revision, old.revision);
        if (
          old.archived ||
          !transitions(old.status, asStaff ? actor.role : 'customer').includes(
            status,
          )
        )
          throw new BoardingError('invalidState', 409);
        const checkHandoff =
          status === 'confirmed' || status === 'send_for_confirmation';
        if (checkHandoff) {
          validateStay(old, status === 'confirmed' ? undefined : hotelDay());
          const ids = old.dogs.map((d) => d.dogId || d.id);
          if (
            !ids.length ||
            ids.some((k) => !keySchema.safeParse(k).success) ||
            new Set(ids).size !== ids.length
          )
            throw new BoardingError('invalidDog');
          await enforceDates(tx, db, old);
          await ownedDogs(tx, db, old.ownerId, ids);
        }
        // Only the customer can establish evidence. Staff decisions preserve it.
        const proof = asStaff
          ? undefined
          : await agreementForSubmission(tx, db, false, acknowledgement);
        if (checkHandoff) await enforceHandoffHours(tx, db, old);
        await email?.queue(tx);
        const at = new Date().toISOString();
        tx.update(ref, {
          ...(!asStaff && { acknowledgement: proof ?? FieldValue.delete() }),
          status,
          revision: revision + 1,
          history: [...old.history, { at, status }],
        });
        if (!asStaff) queueManagerNotification(tx, ref, status);
        signalBookingChange(tx, db, old.ownerId, status, old.status);
        tx.create(ref.collection('audit').doc(), {
          at,
          status,
          actorId: actor.uid,
          revision: revision + 1,
        });
      });
      await email?.afterCommit();
      return { id, status };
    },
  );
}
