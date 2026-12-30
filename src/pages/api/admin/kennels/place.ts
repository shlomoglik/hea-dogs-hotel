import { endpoint } from '@/lib/api/endpoint';
import { placeDog } from '@/lib/api/placements';
import { placementCommand } from '@/lib/boarding/placements';
export default endpoint(
  'POST',
  'placeDogs',
  placementCommand,
  ({ db, actor }, input) => placeDog(db, actor.uid, input),
);
