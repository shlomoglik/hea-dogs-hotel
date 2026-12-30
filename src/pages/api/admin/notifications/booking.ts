import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import {
  notificationId,
  readNotificationBooking,
} from '@/lib/api/managerNotifications';

export default endpoint(
  'GET',
  'notifyReview',
  z.strictObject({ id: notificationId }),
  ({ db, actor }, { id }) => readNotificationBooking(db, actor.uid, id),
);
