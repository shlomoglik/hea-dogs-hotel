import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import {
  managerPreference,
  requireLocalNotifications,
} from '@/lib/api/managerNotifications';

export default endpoint(
  'PATCH',
  'notifyReview',
  z.strictObject({ enabled: z.boolean() }),
  async ({ db, actor }, { enabled }) => {
    requireLocalNotifications();
    await managerPreference(db, actor.uid).set({ enabled });
    return { enabled };
  },
);
