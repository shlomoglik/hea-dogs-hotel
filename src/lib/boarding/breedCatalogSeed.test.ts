import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { breedCatalogSchema, searchBreedCatalog } from './breedCatalog';
import {
  breedCatalogPlaceholderPath,
  breedCatalogSeed,
} from './breedCatalogSeed';

test('loads the bundled first release with a local fallback and no image dependencies', () => {
  expect(breedCatalogSchema.parse(breedCatalogSeed)).toEqual(breedCatalogSeed);
  expect(breedCatalogSeed.version).toBe(1);
  expect(breedCatalogPlaceholderPath).toBe('/hea.svg');
  expect(
    existsSync(join(process.cwd(), 'public', breedCatalogPlaceholderPath)),
  ).toBe(true);
  for (const choice of searchBreedCatalog(breedCatalogSeed, '', 'en'))
    expect(choice.thumbnail).toEqual({ kind: 'placeholder' });
});

test.each([
  ['breed-beagle', 'ביגל', 'beagle'],
  ['breed-dachshund', 'כלב נקניק', 'Doxie'],
  ['breed-french-bulldog', 'פרנצ׳י', 'Frenchie'],
  ['breed-german-shepherd', 'רועה גרמני', 'GSD'],
  ['breed-golden-retriever', 'גולדן רטריבר', 'Golden'],
  ['breed-labrador-retriever', 'לברדור', 'Lab'],
  ['breed-shih-tzu', 'שיצו', 'Shih-Tzu'],
  ['breed-yorkshire-terrier', 'יורקי', 'Yorkie'],
])(
  'finds %s by its Hebrew and English terms in either locale',
  (id, he, en) => {
    for (const locale of ['he', 'en'] as const)
      for (const query of [he, en])
        expect(searchBreedCatalog(breedCatalogSeed, query, locale)[0]?.id).toBe(
          id,
        );
  },
);

test('keeps mixed, unknown and an unmatched synthetic legacy value distinct', () => {
  expect(
    searchBreedCatalog(breedCatalogSeed, '', 'he')
      .slice(0, 2)
      .map(({ id }) => id),
  ).toEqual(['mixed', 'unknown']);
  expect(
    searchBreedCatalog(breedCatalogSeed, 'כלב מעורב', 'en').map(({ id }) => id),
  ).toEqual(['mixed']);
  expect(
    searchBreedCatalog(breedCatalogSeed, 'unknown', 'he').map(({ id }) => id),
  ).toEqual(['unknown']);
  expect(
    searchBreedCatalog(breedCatalogSeed, 'Demo unmapped breed 0042', 'en'),
  ).toEqual([]);
});
