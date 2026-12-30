import { endpoint, empty } from '@/lib/api/endpoint';
import { readHours } from '@/lib/api/hours';

export default endpoint('GET', 'manageHours', empty, async ({ db }) =>
  readHours(db),
);
