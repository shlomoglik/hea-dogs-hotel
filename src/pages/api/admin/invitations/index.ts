import { endpoint } from '@/lib/api/endpoint';
import { readBooking } from '@/lib/api/records';
import { cursorSchema, pageOf } from '@/lib/api/pages';
export default endpoint('GET', 'staff', cursorSchema, async ({ db }, cursor) =>
  pageOf(db, 'invitations', cursor, readBooking, (b) => b.status !== 'draft'),
);
