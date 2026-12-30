import { endpoint } from '@/lib/api/endpoint';
import { readBooking } from '@/lib/api/records';
import { cursorSchema, pageOf } from '@/lib/api/pages';
export default endpoint(
  'GET',
  'deskRead',
  cursorSchema,
  async ({ db }, cursor) =>
    pageOf(
      db,
      'invitations',
      cursor,
      (doc) => ({ ...readBooking(doc), identityNumber: '' }),
      (b) => b.status !== 'draft',
    ),
);
