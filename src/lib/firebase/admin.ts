import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';
import { getFirestore } from 'firebase-admin/firestore';
import { serverTarget } from './target';

function app() {
  const { projectId, mode } = serverTarget(
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    process.env,
  );
  const existing = getApps().find((candidate) => candidate.name === 'boarding');
  if (existing) {
    if (existing.options.projectId !== projectId)
      throw new Error('Firebase project changed. Restart the server.');
    return existing;
  }
  if (mode === 'emulator') return initializeApp({ projectId }, 'boarding');
  if (mode === 'staging') {
    return initializeApp(
      { projectId, credential: applicationDefault() },
      'boarding',
    );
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
  storage: () => getStorage(app()),
  firestore: () => getFirestore(app()),
};
export default admin;
