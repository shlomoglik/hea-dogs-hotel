import admin from '../src/lib/firebase/admin';
import { keySchema } from '../src/lib/boarding/model';
import { dogsFor, workspace } from '../src/lib/api/records';
import { recoverStoppedImageWrites } from '../src/lib/api/imagePublication';
import { requirePrivateImageEmulator } from '../src/lib/api/privateImage';

async function main() {
  const [confirmation, owner, dogId, ...extra] = process.argv.slice(2);
  if (confirmation !== '--confirm-writers-stopped' || extra.length)
    throw new Error(
      'Confirm writers stopped and select a synthetic owner and optional dog.',
    );
  const uid = keySchema.parse(owner);
  if (!uid.startsWith('demo-')) throw new Error('Synthetic owner required.');
  requirePrivateImageEmulator();
  if (
    process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199' ||
    (process.env.STORAGE_EMULATOR_HOST &&
      process.env.STORAGE_EMULATOR_HOST !== 'http://127.0.0.1:9199')
  )
    throw new Error('Loopback Storage emulator required.');
  const db = admin.firestore();
  if (dogId) {
    const id = keySchema.parse(dogId);
    const ref = dogsFor(db, uid)
      .doc(id)
      .collection('privatePhotos')
      .doc('gallery');
    await recoverStoppedImageWrites(ref, uid, { kind: 'dog', dogId: id });
  } else {
    const ref = workspace(db, uid).collection('privateImages').doc('avatar');
    await recoverStoppedImageWrites(ref, uid, { kind: 'avatar' });
  }
}
void main().catch(() => {
  console.error(
    'Recovery failed. Check emulator configuration and selected scope.',
  );
  process.exitCode = 1;
});
