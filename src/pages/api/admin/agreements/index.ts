import { endpoint, empty } from '@/lib/api/endpoint';
import { agreementSummary } from '@/lib/api/agreements';

export default endpoint('GET', 'admin', empty, async ({ db }) =>
  db.runTransaction((tx) => agreementSummary(tx, db), { readOnly: true }),
);
