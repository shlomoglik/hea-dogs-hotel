import {
  breedCatalogSchema,
  normalizeBreedQuery,
  searchBreedCatalog,
} from './breedCatalog';

const placeholder = { kind: 'placeholder' };
const terrier = {
  id: 'breed-demo-terrier',
  names: {
    en: { label: 'Silver Terrier', aliases: ['Demo terrier', 'ST'] },
    he: { label: 'טרייר כסוף', aliases: ['טרייר דוגמה'] },
  },
  thumbnail: placeholder,
};
const hound = {
  id: 'breed-demo-hound',
  names: {
    en: { label: 'Silver Hound', aliases: ['Demo hound'] },
    he: { label: 'כלב ציד כסוף', aliases: ['כלב ציד לדוגמה'] },
  },
  thumbnail: {
    kind: 'local-image',
    path: '/breed-thumbnails/demo-hound.webp',
    sourceUrl: 'https://images.example.test/fixture',
    license: {
      name: 'Synthetic fixture license',
      url: 'https://images.example.test/license',
    },
    attribution: 'Synthetic fixture creator',
    fallback: 'placeholder',
  },
};
const manifest = { version: 1, breeds: [terrier, hound] };
const catalog = breedCatalogSchema.parse(manifest);

test('normalizes case, Hebrew marks and punctuation without changing labels', () => {
  expect(normalizeBreedQuery('　ＳÍLVER–TERRIER! ')).toBe('silver terrier');
  expect(normalizeBreedQuery('טֶרְיֵיר־כָּסוּף')).toBe('טרייר כסוף');
  expect(normalizeBreedQuery('ט״כ')).toBe('טכ');
  expect(
    searchBreedCatalog(catalog, 'טֶרְיֵיר־כָּסוּף', 'en')[0].names.en.label,
  ).toBe('Silver Terrier');
});

test.each(['en', 'he'] as const)(
  'searches both languages and aliases with interface locale %s',
  (locale) => {
    for (const query of ['ST', 'DeMo TERRIER', 'טרייר דוגמה', 'ter sil'])
      expect(
        searchBreedCatalog(catalog, query, locale).map(({ id }) => id),
      ).toEqual([terrier.id]);
  },
);

test('ranks exact aliases ahead of prefixes and returns all ambiguous matches', () => {
  const other = {
    ...hound,
    names: {
      ...hound.names,
      en: { ...hound.names.en, aliases: ['ST Hound', 'Demo terrier'] },
    },
  };
  const changed = breedCatalogSchema.parse({
    ...manifest,
    breeds: [other, terrier],
  });
  expect(searchBreedCatalog(changed, 'st', 'en').map(({ id }) => id)).toEqual([
    terrier.id,
    hound.id,
  ]);
  expect(
    searchBreedCatalog(changed, 'demo terrier', 'en').map(({ id }) => id),
  ).toEqual([hound.id, terrier.id]);
  expect(searchBreedCatalog(catalog, 'unmapped legacy text', 'he')).toEqual([]);
});

test('retains stable IDs through label changes and separates mixed and unknown', () => {
  const newer = breedCatalogSchema.parse({
    version: 2,
    breeds: [
      {
        ...terrier,
        names: {
          ...terrier.names,
          en: { label: 'Renamed Terrier', aliases: ['ST'] },
        },
      },
    ],
  });
  expect(searchBreedCatalog(newer, 'ST', 'en')[0].id).toBe(terrier.id);
  expect(
    searchBreedCatalog(catalog, 'מעורב', 'en').map(({ id }) => id),
  ).toEqual(['mixed']);
  expect(
    searchBreedCatalog(catalog, 'unknown', 'he').map(({ id }) => id),
  ).toEqual(['unknown']);
  expect(searchBreedCatalog(catalog, '', 'he').map(({ id }) => id)).toEqual([
    'mixed',
    'unknown',
    terrier.id,
    hound.id,
  ]);
});

test('requires a version, distinct stable IDs and meaningful terms in both languages', () => {
  expect(
    breedCatalogSchema.safeParse({ ...manifest, version: 0 }).success,
  ).toBe(false);
  expect(
    breedCatalogSchema.safeParse({ ...manifest, breeds: [terrier, terrier] })
      .success,
  ).toBe(false);
  for (const id of ['mixed', 'unknown', 'Breed/Demo']) {
    expect(
      breedCatalogSchema.safeParse({
        ...manifest,
        breeds: [{ ...terrier, id }],
      }).success,
    ).toBe(false);
  }
  for (const names of [
    { en: terrier.names.en },
    { ...terrier.names, he: { label: '—', aliases: [] } },
  ]) {
    expect(
      breedCatalogSchema.safeParse({
        ...manifest,
        breeds: [{ ...terrier, names }],
      }).success,
    ).toBe(false);
  }
});

test('requires explicit local image rights and a placeholder fallback per file', () => {
  expect(searchBreedCatalog(catalog, 'demo hound', 'en')[0].thumbnail).toEqual(
    hound.thumbnail,
  );
  for (const patch of [
    { path: 'https://images.example.test/hound.webp' },
    { path: '/breed-thumbnails/../hound.webp' },
    { path: '/breed-thumbnails/hound.svg' },
    { sourceUrl: undefined },
    { sourceUrl: 'http://images.example.test/fixture' },
    { license: undefined },
    { license: { name: 'Fixture license' } },
    { attribution: ' ' },
    { fallback: undefined },
  ]) {
    const bad = { ...hound, thumbnail: { ...hound.thumbnail, ...patch } };
    expect(
      breedCatalogSchema.safeParse({ ...manifest, breeds: [bad] }).success,
    ).toBe(false);
  }
});
