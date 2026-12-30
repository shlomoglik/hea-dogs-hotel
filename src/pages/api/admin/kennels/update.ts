import { endpoint } from '@/lib/api/endpoint';
import { changeKennel } from '@/lib/api/kennels';
import { kennelCommand } from '@/lib/boarding/kennels';
export default endpoint(
  'PATCH',
  'manageKennels',
  kennelCommand,
  ({ db, actor }, input) => changeKennel(db, actor.uid, input),
);
