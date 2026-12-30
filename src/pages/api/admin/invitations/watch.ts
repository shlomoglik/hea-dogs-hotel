import { endpoint, empty } from '@/lib/api/endpoint';
import { prepareReviewWatch } from '@/lib/api/bookingSignals';

export default endpoint('POST', 'deskRead', empty, async ({ db }) => {
  await prepareReviewWatch(db);
  return { ready: true };
});
