import { offlineBreedCatalog } from '../../src/lib/boarding/breedCatalogOffline';
import { audit, capture, publicRequest } from './capture';
import { catalogQid, maxOriginalBytes } from './metadata';
import { publishRelease, readActive } from './release';

async function main() {
  const [mode, input, output, reuse] = process.argv.slice(2);
  if (!input)
    throw new Error(
      'Usage: capture DIR | audit DIR | pack CAPTURE_DIR RELEASE_DIR | repack CAPTURE_DIR RELEASE_DIR VERIFIED_RELEASE_DIR | check RELEASE_DIR',
    );

  if (mode === 'capture') await capture(input);
  else if (mode === 'audit') {
    const rows = await audit(input);
    const counts: Record<string, number> = {};
    for (const row of rows) {
      const result = 'reason' in row ? row.reason : 'candidate';
      counts[result] = (counts[result] ?? 0) + 1;
    }
    console.log(JSON.stringify({ counts, rows }, null, 2));
  } else if ((mode === 'pack' || mode === 'repack') && output) {
    if (mode === 'repack' && !reuse)
      throw new Error('Pass a verified release to reuse');
    const rows = await audit(input);
    const release = await publishRelease(
      output,
      offlineBreedCatalog.version,
      rows,
      async (candidate) => {
        if (mode === 'repack')
          throw new Error('No previously checked asset for ' + candidate.qid);
        const bytes = await publicRequest(
          new URL(candidate.originalUrl),
          maxOriginalBytes,
        );
        console.error('Fetched revision for ' + candidate.qid);
        return bytes;
      },
      reuse,
    );
    console.log(release.directory);
  } else if (mode === 'check') {
    const { name, release } = await readActive(input);
    const byId = new Map(release.rows.map((row) => [row.id, row.qid]));
    if (
      release.catalogVersion !== offlineBreedCatalog.version ||
      byId.size !== offlineBreedCatalog.breeds.length ||
      offlineBreedCatalog.breeds.some(
        ({ id }) => byId.get(id) !== catalogQid(id),
      )
    )
      throw new Error('Release coverage does not match the catalog');
    console.log(
      name,
      release.rows.length,
      'breeds,',
      release.rows.filter((r) => r.kind === 'local-image').length,
      'local thumbnails',
    );
  } else throw new Error('Unexpected mode or missing output directory');
}

void main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
