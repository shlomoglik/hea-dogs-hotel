import { endpoint, empty } from '@/lib/api/endpoint';
import { readRestrictions } from '@/lib/api/restrictions';
export default endpoint('GET', 'signedIn', empty, async ({ db }) =>
  (await readRestrictions(db))
    .filter((rule) => rule.mode !== 'clear')
    .map(({ day, mode }) => ({ day, mode })),
);
