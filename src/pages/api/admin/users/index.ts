import { z } from 'zod';
import { FieldPath } from 'firebase-admin/firestore';
import { endpoint } from '@/lib/api/endpoint';
import { readProfile } from '@/lib/api/records';
import { keySchema } from '@/lib/boarding/model';

export default endpoint(
  'GET',
  'deskRead',
  z.strictObject({ after: keySchema.optional() }),
  async ({ db }, { after }) => {
    let query = db.collection('workspace').orderBy(FieldPath.documentId());
    if (after) query = query.startAfter(after);
    const snapshot = await query.limit(101).get();
    const page = snapshot.docs.slice(0, 100);
    const items = page.map((doc) => {
      const { ownerName, email, phone } = readProfile(doc);
      return { id: doc.id, ownerName, phone, email };
    });
    return { items, next: snapshot.size > 100 ? { after: page[99].id } : null };
  },
);
