import admin from '../src/lib/firebase/admin';
import { assertIsolated } from '../tests/isolated';

async function seedReviewers() {
  assertIsolated();
  const password = process.env.HEA_DEMO_PASSWORD;
  if (!password) return;
  if (password.length < 6)
    throw new Error('Use at least six disposable characters for local review');
  for (const role of ['desk', 'manager', 'publisher']) {
    await admin
      .auth()
      .createUser({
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
