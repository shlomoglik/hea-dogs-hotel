import { isDeepStrictEqual } from 'node:util';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { assertIsolated } from '../../tests/isolated';
import admin from '../../src/lib/firebase/admin';
import { hash } from './decode';
import { syntheticWorkbook } from './fixture';
import { plan, type IPlan } from './plan';

// A deliberately bounded emulator rehearsal. There is no source argument,
// remote destination, credential option, force flag or general-purpose writer.
const receipt = 'importReceipts/synthetic-boarding-v1';
function entries(preview: IPlan) {
  const contents = new Map<string, object>();
  const add = (path: string, value: object) => {
    if (contents.has(path)) throw new Error('duplicate_target');
    contents.set(path, value);
  };
  for (const { booking, customer } of preview.customers)
    add('workspace/' + booking.ownerId, customer);
  for (const { booking, dog } of preview.pets)
    add('workspace/' + booking.ownerId + '/dogs/' + dog.id, dog);
  for (const { booking, privateSource } of preview.rows) {
    add('workspace/' + booking.ownerId + '/invitations/' + booking.id, booking);
    add(receipt + '/sources/' + booking.id, privateSource);
  }
  return contents;
}

function fixture() {
  const input = syntheticWorkbook();
  const preview = plan(input);
  const { total } = preview.report;
  // A change to the fixture requires reviewing the planned partition again.
  if (
    total.input !== 12 ||
    total.eligible !== 6 ||
    total.excluded !== 1 ||
    total.exception !== 5
  )
    throw new Error('review_partition');
  const documents = entries(preview);
  const fingerprint = hash(
    JSON.stringify([input, Array.from(documents.entries())]),
  );
  return { preview, documents, fingerprint };
}

export function previewRehearsal() {
  const { preview, fingerprint } = fixture();
  return { fingerprint, report: preview.report, writes: 0 };
}

// A rollback may not strand a new booking, care note or audit trail, even when
// the parent itself has not changed. Read the app's child paths transactionally.
async function checkChildren(
  tx: Transaction,
  db: Firestore,
  documents: Map<string, object>,
) {
  const collections = [receipt + '/sources'];
  for (const path of documents.keys()) {
    if (/^workspace\/[^/]+$/.test(path))
      collections.push(path + '/dogs', path + '/invitations');
    if (path.includes('/invitations/'))
      collections.push(path + '/audit', path + '/staffNotes');
  }
  const snapshots = await Promise.all(
    collections.map((path) => tx.get(db.collection(path))),
  );
  if (
    snapshots.some((snapshot) =>
      snapshot.docs.some((doc) => !documents.has(doc.ref.path)),
    )
  )
    throw new Error('unexpected_children');
}

export async function rehearse(
  mode: 'apply' | 'rollback',
  fingerprint: string,
) {
  assertIsolated();
  if (mode !== 'apply' && mode !== 'rollback') throw new Error('unknown_mode');
  const run = fixture();
  if (run.fingerprint !== fingerprint) throw new Error('preview_changed');
  const { documents, preview } = run;
  const db = admin.firestore();
  const { report } = preview;
  for (const { booking, customer } of preview.customers) {
    const user = await admin.auth().getUser(booking.ownerId);
    if (
      !user.uid.startsWith('demo-migration-') ||
      user.email !== customer.email ||
      !user.email.endsWith('@example.test')
    )
      throw new Error('fixture_identity_mismatch');
  }
  const targets = new Map<string, object>();
  for (const [path, value] of documents)
    targets.set(path, { ...value, importRun: fingerprint });
  targets.set(receipt, { fingerprint, report, documentCount: documents.size });
  const refs = Array.from(targets.keys(), (path) => db.doc(path));
  const result = await db.runTransaction(async (tx) => {
    const existing = await tx.getAll(...refs);
    const complete = existing.every(
      (doc) =>
        doc.exists && isDeepStrictEqual(doc.data(), targets.get(doc.ref.path)),
    );
    const empty = existing.every((doc) => !doc.exists);
    if (!complete && !empty) throw new Error('target_or_receipt_changed');
    await checkChildren(tx, db, documents);
    if ((mode === 'apply' && complete) || (mode === 'rollback' && empty))
      return { writes: 0, unchanged: true };
    for (const ref of refs) {
      if (mode === 'apply') tx.create(ref, targets.get(ref.path)!);
      else tx.delete(ref);
    }
    return { writes: refs.length, unchanged: false };
  });
  const { input, eligible, excluded, exception } = report.total;
  return {
    ...result,
    mode,
    input,
    excluded,
    exception,
    migrated: mode === 'apply' ? eligible : 0,
    rolledBack: mode === 'rollback' && !result.unchanged ? eligible : 0,
  };
}
