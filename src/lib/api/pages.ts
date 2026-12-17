import type { Firestore, DocumentSnapshot } from 'firebase-admin/firestore';
import { FieldPath } from 'firebase-admin/firestore';
import { z } from 'zod';
import { keySchema } from '../boarding/model';

export const cursorSchema = z
  .strictObject({ owner: keySchema.optional(), after: keySchema.optional() })
  .refine((input) => !!input.owner === !!input.after);

// Subcollection document IDs need the parent UID as well. Bound each response.
export async function pageOf<T>(
  db: Firestore,
  kind: 'dogs' | 'invitations',
  cursor: z.output<typeof cursorSchema>,
  read: (doc: DocumentSnapshot) => T,
  include: (item: T) => boolean = () => true,
) {
  let query = db.collectionGroup(kind).orderBy(FieldPath.documentId());
  if (cursor.owner && cursor.after)
    query = query.startAfter(
      db.doc('workspace/' + cursor.owner + '/' + kind + '/' + cursor.after),
    );
  const page = await query.limit(101).get();
  const refs = page.docs.slice(0, 100);
  const last = refs.at(-1);
  return {
    items: refs.map(read).filter(include),
    next:
      page.size > 100 && last
        ? { owner: last.ref.parent.parent!.id, after: last.id }
        : null,
  };
}
