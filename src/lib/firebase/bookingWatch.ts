import {
  connectFirestoreEmulator,
  doc,
  getFirestore,
  onSnapshot,
  type Firestore,
} from 'firebase/firestore';
import { clientAuth } from './index';
import { demoProject } from './target';

let client: Firestore | undefined;

function signalStore() {
  if (client) return client;
  const app = clientAuth().app;
  const project = app.options.projectId;
  if (
    !project ||
    project !== process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    (project.startsWith('demo-') && project !== demoProject)
  )
    throw new Error('Unexpected Firebase project');
  const db = getFirestore(app);
  if (project === demoProject) connectFirestoreEmulator(db, '127.0.0.1', 8180);
  client = db;
  return db;
}

export function watchBookingSignal(
  path: string,
  changed: () => void,
  failed: () => void,
) {
  return onSnapshot(
    doc(signalStore(), path),
    { includeMetadataChanges: true },
    (snapshot) => {
      // Never render a snapshot or trust cached data. The first server result
      // (even a missing marker) closes the gap between fetch and subscription.
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites)
        changed();
    },
    failed,
  );
}
