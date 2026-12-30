import { endpoint } from '@/lib/api/endpoint';
import { bookingTarget, notesFor } from '@/lib/api/staffNotes';

export default endpoint(
  'GET',
  'deskRead',
  bookingTarget,
  async ({ db }, target) => {
    const notes = await notesFor(db, target);
    const snapshot = await notes.orderBy('at', 'desc').get();
    return snapshot.docs.map((doc) => ({
      id: doc.id,
      at: doc.get('at'),
      text: doc.get('text'),
    }));
  },
);
