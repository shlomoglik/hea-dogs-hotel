import admin from '../src/lib/firebase/admin';
import { attemptPreview } from '../src/lib/api/previewMailbox';
import { assertIsolated } from '../tests/isolated';

// A single bounded pass against a running demo pair. No scheduler or endpoint.
async function recover() {
  assertIsolated();
  const jobs = await admin
    .firestore()
    .collectionGroup('bookingEmails')
    .where('state', 'in', ['pending', 'retry'])
    .limit(50)
    .get();
  for (const job of jobs.docs) await attemptPreview(job.ref);
  console.log(`Local preview jobs checked ${jobs.size}`);
}

recover().catch(() => {
  console.error('Preview recovery incomplete. Check the local emulator pair.');
  process.exitCode = 1;
});
