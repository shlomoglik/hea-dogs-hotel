import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function app() {
  const existing = getApps().find((candidate) => candidate.name === 'boarding');
  if (existing) return existing;
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const storeHost = process.env.FIRESTORE_EMULATOR_HOST;
  if (!projectId) throw new Error('Firebase project is not configured');
  // Never accept emulator tokens alongside a non-emulated database.
  if (authHost || storeHost || projectId.startsWith('demo-')) {
    if (
      projectId !== 'demo-hea-boarding' ||
      authHost !== '127.0.0.1:9099' ||
      storeHost !== '127.0.0.1:8180'
    ) {
      throw new Error('Expected the isolated local emulator pair');
    }
    return initializeApp({ projectId }, 'boarding');
  }
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(
    /\\n/g,
    '\n',
  );
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  if (!privateKey || !clientEmail)
    throw new Error('Firebase server credentials unavailable');
  return initializeApp(
    { projectId, credential: cert({ projectId, clientEmail, privateKey }) },
    'boarding',
  );
}

const admin = {
  auth: () => getAuth(app()),
  firestore: () => getFirestore(app()),
};
export default admin;
