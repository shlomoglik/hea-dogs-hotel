import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  normalizeBreedQuery,
  searchBreedCatalog,
} from '../boarding/breedCatalog';
import { offlineBreedCatalog } from '../boarding/breedCatalogOffline';
import {
  manualBreedName,
  type BreedSelection,
} from '../boarding/breedSelection';
import { BoardingError } from '../boarding/model';
import { workspace } from './records';

const breeds = searchBreedCatalog(offlineBreedCatalog, '', 'en');
const catalog = new Map(breeds.map((breed) => [breed.id, breed]));
const knownNames = new Set(
  breeds.flatMap(({ names }) =>
    Object.values(names).flatMap(({ label, aliases }) =>
      [label, ...aliases].map(normalizeBreedQuery),
    ),
  ),
);
export const suggestionName = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[\p{Letter} ]+$/u);
export const suggestionRow = z.strictObject({
  name: suggestionName,
  count: z.int().positive(),
  status: z.literal('pending'),
});

export function validateBreedSelection(
  breed: string,
  selection?: BreedSelection,
) {
  if (!selection) return;
  if (selection.origin === 'catalog') {
    const entry = catalog.get(selection.id);
    if (
      !entry ||
      !Object.values(entry.names).some(({ label }) => label === breed)
    )
      throw new BoardingError('invalid');
  } else if (!manualBreedName.safeParse(breed).success) {
    throw new BoardingError('invalid');
  }
}

export function breedSuggestion(breed: string, selection?: BreedSelection) {
  if (selection?.origin !== 'manual') return null;
  const name = normalizeBreedQuery(breed);
  // Accept name-like suggestions only. Keep other manual values on the profile.
  return /^[\p{Letter}\p{Mark} .\p{Pd}'’׳"״·]+$/u.test(breed) &&
    suggestionName.safeParse(name).success &&
    !knownNames.has(name)
    ? name
    : null;
}

export const breedSuggestions = (db: Firestore) =>
  db.collection('breedSuggestions');

export async function captureBreedSuggestions(
  tx: Transaction,
  db: Firestore,
  uid: string,
  proposals: (string | null)[],
) {
  const names = [...new Set(proposals.filter((name) => name !== null))];
  if (!names.length) return;
  const entries = names.map((name) => {
    const key = createHash('sha256').update(name).digest('hex');
    return {
      name,
      aggregate: breedSuggestions(db).doc(key),
      marker: workspace(db, uid).collection('breedSuggestionVotes').doc(key),
    };
  });
  const marked = await tx.getAll(...entries.map(({ marker }) => marker));
  const uncounted = entries.filter((_, i) => !marked[i].exists);
  if (!uncounted.length) return;
  const aggregates = await tx.getAll(
    ...uncounted.map(({ aggregate }) => aggregate),
  );
  uncounted.forEach(({ aggregate, marker, name }, i) => {
    const current = aggregates[i];
    if (current.exists) {
      const { count } = suggestionRow.parse(current.data());
      tx.update(aggregate, { count: count + 1 });
    } else {
      tx.create(aggregate, { name, count: 1, status: 'pending' });
    }
    tx.create(marker, {});
  });
}
