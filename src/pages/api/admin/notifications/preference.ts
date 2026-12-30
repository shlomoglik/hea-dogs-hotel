import { z } from 'zod';
import { empty, endpoint } from '@/lib/api/endpoint';
import {
  managerPreference,
  requireLocalNotifications,
} from '@/lib/api/managerNotifications';

const read = endpoint('GET', 'notifyReview', empty, async ({ db, actor }) => {
  requireLocalNotifications();
  const saved = await managerPreference(db, actor.uid).get();
  return { enabled: saved.get('enabled') === true };
});

const write = endpoint(
  'PATCH',
  'notifyReview',
  z.strictObject({ enabled: z.boolean() }),
  async ({ db, actor }, { enabled }) => {
    requireLocalNotifications();
    await managerPreference(db, actor.uid).set({ enabled });
    return { enabled };
  },
);

export default function preference(...args: Parameters<typeof write>) {
  const [request, response] = args;
  if (request.method === 'GET') return read(...args);
  if (request.method !== 'PATCH') {
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Allow', 'GET, PATCH');
    return response.status(405).json({ error: 'method' });
  }
  return write(...args);
}
