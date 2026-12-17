import { endpoint, empty } from '@/lib/api/endpoint';
import { readRestrictions } from '@/lib/api/restrictions';
export default endpoint('GET', 'staff', empty, async ({ db }) =>
  readRestrictions(db),
);
