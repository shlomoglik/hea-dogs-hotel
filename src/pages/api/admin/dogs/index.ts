import { endpoint } from '@/lib/api/endpoint';
import { readDog, ownerOf } from '@/lib/api/records';
import { cursorSchema, pageOf } from '@/lib/api/pages';
export default endpoint(
  'GET',
  'deskRead',
  cursorSchema,
  async ({ db }, cursor) =>
    pageOf(db, 'dogs', cursor, (doc) => ({
      ...readDog(doc),
      ownerId: ownerOf(doc),
    })),
);
