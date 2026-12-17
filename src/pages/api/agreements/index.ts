import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import { offerFor } from '@/lib/api/agreements';
import { language } from '@/lib/boarding/agreement';

export default endpoint(
  'GET',
  'signedIn',
  z.strictObject({ locale: language }),
  async ({ db }, { locale }) =>
    db.runTransaction((tx) => offerFor(tx, db, locale), { readOnly: true }),
);
