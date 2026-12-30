import { endpoint, empty } from '@/lib/api/endpoint';
import { workspace, readProfile } from '@/lib/api/records';
import { hotelDay } from '@/lib/boarding/dates';
import type { ISession } from '@/lib/boarding/model';

export default endpoint(
  'GET',
  'signedIn',
  empty,
  async ({ db, actor }): Promise<ISession> => ({
    role: actor.role,
    capabilities: actor.capabilities,
    profile: readProfile(await workspace(db, actor.uid).get(), actor),
    today: hotelDay(),
  }),
);
