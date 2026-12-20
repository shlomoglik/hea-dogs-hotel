import { z } from 'zod';
import {
  breedCatalogSchema,
  normalizeBreedQuery,
} from '../../src/lib/boarding/breedCatalog';
import { breedCatalogSeed } from '../../src/lib/boarding/breedCatalogSeed';

const qid = z.string().regex(/^Q[1-9]\d*$/);
const label = z.string().trim().min(1).max(160).refine(normalizeBreedQuery);
const sourceRow = z.strictObject({
  qid,
  numbers: z.array(z.string().trim().min(1)).min(1),
  en: label,
  enAliases: z.array(label),
  he: label.nullable(),
  heAliases: z.array(label),
});
const snapshot = z
  .array(sourceRow)
  .min(1)
  .refine(
    (rows) => new Set(rows.map((row) => row.qid)).size === rows.length,
    'Duplicate Wikidata entity',
  );
const literals = z.object({ type: z.literal('literal'), value: z.string() });
const sparqlResult = z.object({
  results: z.object({
    bindings: z
      .array(
        z.object({
          breed: z.object({
            type: z.literal('uri'),
            value: z
              .string()
              .regex(/^https?:\/\/www\.wikidata\.org\/entity\/Q[1-9]\d*$/),
          }),
          number: literals,
          en: literals,
          he: literals.optional(),
          enAliases: literals.optional(),
          heAliases: literals.optional(),
        }),
      )
      .min(1),
  }),
});

function terms(values: string[]) {
  return [
    ...new Set(values.map((value) => value.trim()).filter(normalizeBreedQuery)),
  ].sort();
}

// Multiple catalog numbers can point to the same entity. Preserve them all
// while assigning the selectable entry by Q ID, never by catalog number.
export function projectWikidata(input: unknown) {
  const { results } = sparqlResult.parse(input);
  const rows = new Map<string, z.output<typeof sourceRow>>();
  for (const {
    breed,
    number,
    en,
    he,
    enAliases,
    heAliases,
  } of results.bindings) {
    const id = qid.parse(breed.value.split('/').at(-1));
    const previous = rows.get(id);
    if (
      previous &&
      (previous.en !== en.value || previous.he !== (he?.value ?? null))
    )
      throw new Error('Conflicting labels for ' + id);
    rows.set(id, {
      qid: id,
      numbers: terms([...(previous?.numbers ?? []), number.value]),
      en: en.value,
      enAliases: terms([
        ...(previous?.enAliases ?? []),
        ...(enAliases?.value.split('|') ?? []),
      ]),
      he: he?.value ?? null,
      heAliases: terms([
        ...(previous?.heAliases ?? []),
        ...(heAliases?.value.split('|') ?? []),
      ]),
    });
  }
  return snapshot.parse([...rows.keys()].sort().map((key) => rows.get(key)));
}

export function readHebrewDrafts(tsv: string) {
  const drafts = new Map<string, { label: string; aliases: string[] }>();
  for (const line of tsv.trim().split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const [id, name, aliases = '', ...extra] = line.split('\t');
    if (extra.length || drafts.has(id))
      throw new Error('Invalid or duplicate Hebrew draft: ' + id);
    drafts.set(qid.parse(id), {
      label: label.parse(name),
      aliases: terms(aliases.split('|')),
    });
  }
  return drafts;
}

const seedIds = new Map([
  ['Q21102', 'breed-beagle'],
  ['Q29099', 'breed-dachshund'],
  ['Q29149', 'breed-french-bulldog'],
  ['Q38686', 'breed-golden-retriever'],
  ['Q38726', 'breed-labrador-retriever'],
  ['Q39330', 'breed-yorkshire-terrier'],
]);

export function compileCatalog(data: unknown, tsv: string, version: number) {
  const rows = snapshot.parse(data);
  const drafts = readHebrewDrafts(tsv);
  const remaining = new Map(
    breedCatalogSeed.breeds.map((entry) => [entry.id, entry]),
  );
  const breeds = rows.map((row) => {
    const id = seedIds.get(row.qid) ?? 'breed-wd-' + row.qid.toLowerCase();
    const seed = remaining.get(id);
    remaining.delete(id);
    const draft = drafts.get(row.qid);
    if (draft && row.he)
      throw new Error('Hebrew draft shadows Wikidata label: ' + row.qid);
    drafts.delete(row.qid);
    const he = seed?.names.he.label ?? row.he ?? draft?.label;
    if (!he) throw new Error('Missing Hebrew label for ' + row.qid);
    const en = seed?.names.en.label ?? row.en;
    return {
      id,
      names: {
        en: {
          label: en,
          aliases: terms([
            row.en,
            ...row.enAliases,
            ...(seed?.names.en.aliases ?? []),
          ]).filter(
            (alias) => normalizeBreedQuery(alias) !== normalizeBreedQuery(en),
          ),
        },
        he: {
          label: he,
          aliases: terms([
            row.he ?? '',
            ...row.heAliases,
            ...(draft?.aliases ?? []),
            ...(seed?.names.he.aliases ?? []),
          ]).filter(
            (alias) => normalizeBreedQuery(alias) !== normalizeBreedQuery(he),
          ),
        },
      },
      thumbnail: { kind: 'placeholder' },
    };
  });
  if (drafts.size)
    throw new Error(
      'Hebrew drafts without a source match: ' + [...drafts.keys()].join(', '),
    );
  return breedCatalogSchema.parse({
    version,
    breeds: [...remaining.values(), ...breeds],
  });
}
