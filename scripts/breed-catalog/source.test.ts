import { breedCatalogSeed } from '../../src/lib/boarding/breedCatalogSeed';
import { searchBreedCatalog } from '../../src/lib/boarding/breedCatalog';
import {
  offlineBreedCatalog,
  selectOfflineBreedCatalog,
} from '../../src/lib/boarding/breedCatalogOffline';
import { compileCatalog, projectWikidata } from './source';
import bundledSource from './wikidata.snapshot.json';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const literal = (value: string) => ({ type: 'literal', value });

function binding(id: string, number: string) {
  return {
    breed: { type: 'uri', value: 'http://www.wikidata.org/entity/' + id },
    number: literal(number),
    en: literal('Demo Test Breed ' + id),
    enAliases: literal('Sample name|Another alias|Sample name'),
    image: literal('ignored'),
    description: literal('ignored'),
  };
}

test('projects names and aliases and retains duplicate catalog numbers as provenance', () => {
  const source = projectWikidata({
    results: {
      bindings: [
        binding('Q99992', '007'),
        binding('Q99991', '009'),
        binding('Q99991', '007'),
      ],
    },
  });
  expect(source).toEqual([
    {
      qid: 'Q99991',
      numbers: ['007', '009'],
      en: 'Demo Test Breed Q99991',
      enAliases: ['Another alias', 'Sample name'],
      he: null,
      heAliases: [],
    },
    {
      qid: 'Q99992',
      numbers: ['007'],
      en: 'Demo Test Breed Q99992',
      enAliases: ['Another alias', 'Sample name'],
      he: null,
      heAliases: [],
    },
  ]);
  const catalog = compileCatalog(
    source,
    'Q99991\tגזע בדיקה\tשם חלופי\nQ99992\tגזע הדגמה\n',
    2,
  );
  expect(searchBreedCatalog(catalog, 'שם חלופי', 'en')[0].id).toBe(
    'breed-wd-q99991',
  );
  expect(
    catalog.breeds.filter(({ id }) => id.startsWith('breed-wd-')),
  ).toHaveLength(2);
});

test('rejects empty, malformed and conflicting source rows before writing', () => {
  expect(() => projectWikidata({ results: { bindings: [] } })).toThrow();
  expect(() =>
    projectWikidata({ results: { bindings: [binding('invalid', '9')] } }),
  ).toThrow();
  const row = binding('Q99991', '007');
  expect(() =>
    projectWikidata({
      results: { bindings: [row, { ...row, en: literal('Different name') }] },
    }),
  ).toThrow(/Conflicting labels/);
  const withHebrew = projectWikidata({
    results: { bindings: [{ ...row, he: literal('גזע בדיקה') }] },
  });
  expect(() => compileCatalog(withHebrew, 'Q99991\tתרגום חלופי', 2)).toThrow(
    /shadows/,
  );
  const withoutHebrew = projectWikidata({ results: { bindings: [row] } });
  expect(() => compileCatalog(withoutHebrew, '', 2)).toThrow(/Missing Hebrew/);
  expect(() =>
    compileCatalog(withoutHebrew, 'Q99991\tגזע בדיקה\nQ99992\tגזע אחר', 2),
  ).toThrow(/without a source match/);
});

test('reproduces the entire recorded source and preserves all seed IDs', () => {
  const drafts = readFileSync(
    join(process.cwd(), 'scripts/breed-catalog/hebrew-drafts.tsv'),
    'utf8',
  );
  expect(compileCatalog(bundledSource, drafts, 2)).toEqual(offlineBreedCatalog);
  expect(bundledSource).toHaveLength(304);
  expect(offlineBreedCatalog.breeds).toHaveLength(306);
  expect(
    offlineBreedCatalog.breeds.every(
      ({ thumbnail }) => thumbnail.kind === 'placeholder',
    ),
  ).toBe(true);
  for (const entry of breedCatalogSeed.breeds) {
    expect(
      offlineBreedCatalog.breeds.find(({ id }) => id === entry.id)?.names.he
        .label,
    ).toBe(entry.names.he.label);
  }
  expect(
    searchBreedCatalog(offlineBreedCatalog, 'בראקו איטליאנו', 'en')[0].id,
  ).toBe('breed-wd-q38255');
  expect(searchBreedCatalog(offlineBreedCatalog, 'Frenchie', 'he')[0].id).toBe(
    'breed-french-bulldog',
  );
});

test('retains the last good snapshot on missing, malformed, stale or incomplete refresh', () => {
  for (const candidate of [
    undefined,
    { version: 3, breeds: [{ id: 'invalid' }] },
    breedCatalogSeed,
    { version: 3, breeds: offlineBreedCatalog.breeds.slice(1) },
  ])
    expect(selectOfflineBreedCatalog(candidate, offlineBreedCatalog)).toBe(
      offlineBreedCatalog,
    );
  expect(
    selectOfflineBreedCatalog(
      { ...offlineBreedCatalog, version: 3 },
      offlineBreedCatalog,
    ).version,
  ).toBe(3);
  expect(selectOfflineBreedCatalog(null)).toBe(breedCatalogSeed);
});
