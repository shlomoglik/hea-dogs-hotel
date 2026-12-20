import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import { readHandoffMonth } from '@/lib/api/hours';

export default endpoint(
  'GET',
  'signedIn',
  z.strictObject({
    month: z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/),
    handoff: z.enum(['arrival', 'pickup']),
  }),
  ({ db }, { month, handoff }) => readHandoffMonth(db, month, handoff),
);
