import { presets } from '../src/lib/boarding/access';
import admin from '../src/lib/firebase/admin';
import { assertIsolated } from '../tests/isolated';

async function seedReviewers() {
  assertIsolated();
  // Only seed new disposable emulator fixtures. Never overwrite a revocation.
  for (const [uid, capabilities] of Object.entries({
    'demo-desk': [...presets.staff, 'placeDogs'],
    'demo-editor': presets.termsAuthor,
  })) {
    const ref = admin.firestore().doc('applicationGrants/' + uid);
    if (!(await ref.get()).exists)
      await ref.create({ revision: 1, capabilities });
  }
  const password = process.env.HEA_DEMO_PASSWORD;
  if (!password) return;
  if (password.length < 6)
    throw new Error('Use at least six disposable characters for local review');
  for (const role of ['desk', 'editor', 'manager', 'publisher']) {
    await admin.auth().createUser({
      uid: 'demo-' + role,
      email: role + '@example.test',
      password,
    });
  }
}
seedReviewers().catch(() => {
  console.error(
    'Unable to create the isolated reviewer accounts. Check the demo variables and emulator pair.',
  );
  process.exitCode = 1;
});
