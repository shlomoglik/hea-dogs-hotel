import { endpoint } from '@/lib/api/endpoint';
import { calendarRevision, restrictions } from '@/lib/api/restrictions';
import { restrictionSchema } from '@/lib/boarding/calendar';
import { checkRevision } from '@/lib/boarding/model';
import { FieldValue } from 'firebase-admin/firestore';

export default endpoint(
  'PATCH',
  'manageRestrictions',
  restrictionSchema,
  async ({ db, actor }, input) => {
    const calendar = calendarRevision(db);
    const rule = restrictions(db).doc(input.day);
    await db.runTransaction(async (tx) => {
      const previous = await tx.get(rule);
      checkRevision(input.revision, previous.data()?.revision ?? 0);
      const change = { ...input, revision: input.revision + 1 };
      tx.set(rule, change);
      tx.create(rule.collection('audit').doc(), {
        ...change,
        actorId: actor.uid,
        at: new Date().toISOString(),
      });
      tx.set(calendar, { revision: FieldValue.increment(1) }, { merge: true });
    });
    return { day: input.day };
  },
);
