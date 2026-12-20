import { z } from 'zod';
import type { ILocale } from './dates';

export function normalizeBreedQuery(value: string) {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{Mark}/gu, '')
    .replace(/['"‘’“”׳״]/g, '')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim();
}

const searchText = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine(normalizeBreedQuery);
const terms = z.strictObject({
  label: searchText,
  aliases: z.array(searchText),
});
const citation = z.url({ protocol: /^https$/ });
const thumbnail = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('placeholder') }),
  z.strictObject({
    kind: z.literal('local-image'),
    path: z
      .string()
      .regex(
        /^\/breed-thumbnails\/[a-z0-9]+(?:-[a-z0-9]+)*\.(?:avif|webp|png|jpg)$/,
      ),
    sourceUrl: citation,
    license: z.strictObject({
      name: z.string().trim().min(1),
      url: citation,
    }),
    attribution: z.string().trim().min(1),
    fallback: z.literal('placeholder'),
  }),
]);

const breed = z.strictObject({
  id: z
    .string()
    .max(80)
    .regex(/^breed-[a-z0-9]+(?:-[a-z0-9]+)*$/),
  names: z.strictObject({ he: terms, en: terms }),
  thumbnail,
});

export const breedCatalogSchema = z
  .strictObject({
    version: z.number().int().positive(),
    breeds: z.array(breed),
  })
  .refine(
    ({ breeds }) => new Set(breeds.map(({ id }) => id)).size === breeds.length,
    { path: ['breeds'], message: 'Breed IDs must be unique' },
  );

type BreedCatalog = z.output<typeof breedCatalogSchema>;
type BreedEntry = z.output<typeof breed>;

const specialChoices = (): BreedEntry[] => [
  {
    id: 'mixed',
    names: {
      he: { label: 'מעורב', aliases: ['כלב מעורב'] },
      en: { label: 'Mixed breed', aliases: ['mixed', 'crossbreed'] },
    },
    thumbnail: { kind: 'placeholder' },
  },
  {
    id: 'unknown',
    names: {
      he: { label: 'גזע לא ידוע', aliases: ['לא ידוע'] },
      en: { label: 'Unknown breed', aliases: ['unknown', 'unsure'] },
    },
    thumbnail: { kind: 'placeholder' },
  },
];

// Accept both languages in either interface. Rank exact matches first, then
// whole-name prefixes, then queries whose tokens each prefix a word in one name.
function matchRank(name: string, query: string, tokens: string[]) {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  const words = name.split(' ');
  return tokens.every((token) => words.some((word) => word.startsWith(token)))
    ? 2
    : Infinity;
}

export function searchBreedCatalog(
  catalog: BreedCatalog,
  input: string,
  locale: ILocale,
) {
  const query = normalizeBreedQuery(input);
  const entries = [...specialChoices(), ...catalog.breeds];
  if (!query) return entries;

  const tokens = query.split(' ');
  const collator = new Intl.Collator(locale);
  return entries
    .map((entry) => {
      const names = Object.values(entry.names).flatMap(({ label, aliases }) => [
        label,
        ...aliases,
      ]);
      const rank = names.reduce(
        (best, name) =>
          Math.min(best, matchRank(normalizeBreedQuery(name), query, tokens)),
        Infinity,
      );
      return { entry, rank };
    })
    .filter(({ rank }) => Number.isFinite(rank))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        collator.compare(
          a.entry.names[locale].label,
          b.entry.names[locale].label,
        ) ||
        a.entry.id.localeCompare(b.entry.id, 'en'),
    )
    .map(({ entry }) => entry);
}
