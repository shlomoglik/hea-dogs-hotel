import { endpoint } from '@/lib/api/endpoint';
import { workspace, readProfile } from '@/lib/api/records';
import {
  checkRevision,
  profileSchema,
  revisionSchema,
} from '@/lib/boarding/model';

export default endpoint(
  'PATCH',
  'signedIn',
  profileSchema.extend({ revision: revisionSchema }),
  async ({ db, actor }, input) => {
    const ref = workspace(db, actor.uid);
    const profile = {
      ...input,
      email: actor.email,
      revision: input.revision + 1,
    };
    await db.runTransaction(async (tx) => {
      const old = readProfile(await tx.get(ref), actor);
      checkRevision(input.revision, old.revision);
      tx.set(ref, profile, { merge: true });
    });
    return profile;
  },
);
