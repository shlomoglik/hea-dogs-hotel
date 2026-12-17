import { FieldValue } from 'firebase-admin/firestore';
import { agreementForSubmission } from './agreements';
import { acceptance } from '../boarding/agreement';
import { enforceDates } from './restrictions';
import { z } from 'zod';
import { endpoint } from './endpoint';
import { bookingsFor, ownedDogs, readBooking, workspace } from './records';
import {
  BoardingError,
  checkRevision,
  keySchema,
  requestSchema,
  revisionSchema,
  statuses,
  transitions,
  validateStay,
  type IBooking,
} from '../boarding/model';
import { hotelDay } from '../boarding/dates';

const existing = z.strictObject({ id: keySchema, revision: revisionSchema });

export const createBooking = endpoint(
  'POST',
  'signedIn',
  requestSchema,
  async ({ db, actor }, input) => {
    validateStay(input, hotelDay());
    const ref = bookingsFor(db, actor.uid).doc();
    const { dogIds, acknowledgement, ...fields } = input;
    await db.runTransaction(async (tx) => {
      const profile = workspace(db, actor.uid);
      const saved = await tx.get(profile);
      if (fields.status !== 'draft') await enforceDates(tx, db, fields);
      const proof = await agreementForSubmission(
        tx,
        db,
        fields.status === 'draft',
        acknowledgement,
      );
      const dogs = await ownedDogs(tx, db, actor.uid, dogIds);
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
      // Populate a new profile once. Later requests do not silently change a saved profile.
      if (!saved.exists)
        tx.create(profile, {
          ownerName: input.ownerName,
          identityNumber: input.identityNumber,
          phone: input.phone,
          email: actor.email,
          revision: 1,
        });
      tx.create(ref, booking);
    });
    return { id: ref.id };
  },
);

export const editBooking = endpoint(
  'PATCH',
  'signedIn',
  requestSchema.extend(existing.shape),
  async ({ db, actor }, input) => {
    const { id, revision, dogIds, acknowledgement, ...fields } = input;
    validateStay(fields, hotelDay());
    const ref = bookingsFor(db, actor.uid).doc(id);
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
      const history =
        old.status === fields.status
          ? old.history
          : [
              ...old.history,
              { status: fields.status, at: new Date().toISOString() },
            ];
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
    });
    return { id };
  },
);

const actionSchema = existing.extend({
  status: z.enum(statuses),
  ownerId: keySchema.optional(),
  acknowledgement: acceptance.optional(),
});
export function changeStatus(asStaff: boolean) {
  return endpoint(
    'PATCH',
    asStaff ? 'staff' : 'signedIn',
    actionSchema,
    async (
      { db, actor },
      { id, revision, status, ownerId, acknowledgement },
    ) => {
      if (asStaff && acknowledgement) throw new BoardingError('invalid');
      if (asStaff ? !ownerId : ownerId !== undefined)
        throw new BoardingError('invalid');
      const ref = bookingsFor(db, ownerId ?? actor.uid).doc(id);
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
        if (status === 'confirmed' || status === 'send_for_confirmation') {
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
        const at = new Date().toISOString();
        tx.update(ref, {
          ...(!asStaff && { acknowledgement: proof ?? FieldValue.delete() }),
          status,
          revision: revision + 1,
          history: [...old.history, { at, status }],
        });
        tx.create(ref.collection('audit').doc(), {
          at,
          status,
          actorId: actor.uid,
          revision: revision + 1,
        });
      });
      return { id, status };
    },
  );
}
