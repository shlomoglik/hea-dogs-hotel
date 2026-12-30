import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import { dogsFor, readDog, readProfile, workspace } from '@/lib/api/records';
import { keySchema } from '@/lib/boarding/model';

export default endpoint(
  'GET',
  'deskRead',
  z.strictObject({ ownerId: keySchema }),
  async ({ db }, { ownerId }) => {
    const [profile, dogs] = await Promise.all([
      workspace(db, ownerId).get(),
      dogsFor(db, ownerId).get(),
    ]);
    const { ownerName, email, phone } = readProfile(profile);
    return {
      customer: { id: ownerId, ownerName, phone, email },
      dogs: dogs.docs.map(readDog),
    };
  },
);
