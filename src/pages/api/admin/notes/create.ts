import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import { bookingTarget, notesFor } from '@/lib/api/staffNotes';
const input = bookingTarget.extend({
  text: z
    .string()
    .max(2000)
    .refine((v) => !!v.trim()),
});
export default endpoint(
  'POST',
  'stayCare',
  input,
  async ({ db, actor }, target) => {
    const notes = await notesFor(db, target);
    // Immutable, append-only entries keep independent edits from replacing each other.
    const ref = await notes.add({
      actorId: actor.uid,
      text: target.text,
      at: new Date().toISOString(),
    });
    return { id: ref.id };
  },
);
