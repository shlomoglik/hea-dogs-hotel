import { breedCatalogSchema } from './breedCatalog';
import { breedCatalogSeed } from './breedCatalogSeed';
import bundled from './data/breedCatalog.expanded.json';

export function selectOfflineBreedCatalog(
  candidate: unknown,
  lastGood = breedCatalogSeed,
) {
  const parsed = breedCatalogSchema.safeParse(candidate);
  if (!parsed.success || parsed.data.version <= lastGood.version)
    return lastGood;
  const ids = new Set(parsed.data.breeds.map(({ id }) => id));
  return lastGood.breeds.every(({ id }) => ids.has(id))
    ? parsed.data
    : lastGood;
}

// This module is offline. A later consumer can load the bundled release and
// keep its last valid copy when a candidate is unavailable or invalid.
export const offlineBreedCatalog = selectOfflineBreedCatalog(bundled);
