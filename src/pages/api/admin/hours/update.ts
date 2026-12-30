import { endpoint } from '@/lib/api/endpoint';
import { updateHours } from '@/lib/api/hours';
import { hoursSchema } from '@/lib/boarding/hours';

export default endpoint(
  'PATCH',
  'manageHours',
  hoursSchema,
  async ({ db, actor }, input) => updateHours(db, actor.uid, input),
);
