import { endpoint, empty } from '@/lib/api/endpoint';
import { bookingsFor, readBooking } from '@/lib/api/records';

export default endpoint('GET', 'signedIn', empty, async ({ db, actor }) =>
  (await bookingsFor(db, actor.uid).get()).docs.map(readBooking),
);
