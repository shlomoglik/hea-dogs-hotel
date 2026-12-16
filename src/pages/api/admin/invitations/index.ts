import { endpoint, empty } from '@/lib/api/endpoint';
import { readBooking } from '@/lib/api/records';

export default endpoint('GET', 'staff', empty, async ({ db }) => {
  const snapshot = await db.collectionGroup('invitations').get();
  return snapshot.docs
    .map(readBooking)
    .filter((booking) => booking.status !== 'draft');
});
