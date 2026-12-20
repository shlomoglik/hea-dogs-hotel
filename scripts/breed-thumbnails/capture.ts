import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { offlineBreedCatalog } from '../../src/lib/boarding/breedCatalogOffline';
import {
  catalogQid,
  commonsTitle,
  depicts,
  reviewCandidate,
  type Candidate,
  type Rejection,
} from './metadata';

const subjects = offlineBreedCatalog.breeds.map(({ id }) => ({
  id,
  qid: catalogQid(id),
}));
const qids = new Set(subjects.map(({ qid }) => qid));
if (qids.size !== subjects.length) throw new Error('Duplicate breed identity');

const userAgent =
  'HEA-Dogs-Hotel-Catalog/1.0 (https://github.com/shlomoglik/hea-dogs-hotel)';
const commons = 'https://commons.wikimedia.org/w/api.php';

export async function publicRequest(url: URL, maxBytes: number) {
  // Serial callers pause before each request. Any HTTP error or partial
  // response aborts the refresh and leaves the release directory untouched.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const response = await fetch(url, {
    headers: { 'User-Agent': userAgent },
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok || !response.body)
    throw new Error(url.hostname + ' HTTP ' + response.status);
  const stream = response.body.getReader();
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await stream.read();
      if (done) break;
      length += value.length;
      if (length > maxBytes) throw new Error('Response exceeds size limit');
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, length);
  } finally {
    await stream.cancel();
  }
}

const binding = z.object({
  breed: z.object({
    value: z
      .string()
      .regex(/^https?:\/\/www\.wikidata\.org\/entity\/Q[1-9]\d*$/),
  }),
  image: z.object({ value: z.url() }).optional(),
});
const wikidata = z.object({
  results: z.object({ bindings: z.array(binding).min(1) }),
});

function parseP18(raw: unknown) {
  const byQid = new Map<string, Set<string>>();
  for (const { breed, image } of wikidata.parse(raw).results.bindings) {
    const id = breed.value.split('/').at(-1)!;
    if (!qids.has(id)) throw new Error('Unexpected Wikidata result');
    const titles = byQid.get(id) ?? new Set();
    if (image) {
      const url = new URL(image.value);
      const prefix = '/wiki/Special:FilePath/';
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.host !== 'commons.wikimedia.org' ||
        !url.pathname.startsWith(prefix) ||
        url.search ||
        url.hash
      )
        throw new Error('Unexpected P18 URL');
      titles.add(
        commonsTitle(
          'File:' + decodeURIComponent(url.pathname.slice(prefix.length)),
        ),
      );
    }
    byQid.set(id, titles);
  }
  if (byQid.size !== subjects.length)
    throw new Error('Incomplete Wikidata response');
  return byQid;
}

function batches<T>(items: T[], size: number) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}

function infoPages(input: unknown) {
  return z
    .object({
      query: z.object({
        pages: z.array(
          z
            .object({
              pageid: z.number().int().positive().optional(),
              title: z.string(),
            })
            .passthrough(),
        ),
      }),
    })
    .parse(input).query.pages;
}

export async function capture(folder: string) {
  await mkdir(folder);
  async function get(
    endpoint: string,
    parameters: Record<string, string>,
    file: string,
  ): Promise<unknown> {
    const url = new URL(endpoint);
    url.search = new URLSearchParams(parameters).toString();
    const bytes = await publicRequest(url, 8 * 1024 * 1024);
    const value = JSON.parse(bytes.toString('utf8'));
    if (!value || value.error || value.warnings || value.continue)
      throw new Error('Incomplete response from ' + url.hostname);
    await writeFile(join(folder, file), bytes, { flag: 'wx' });
    return value;
  }
  const query =
    'SELECT ?breed ?image WHERE { VALUES ?breed { ' +
    subjects.map(({ qid }) => 'wd:' + qid).join(' ') +
    ' } OPTIONAL { ?breed wdt:P18 ?image } } ORDER BY ?breed ?image';
  const p18 = parseP18(
    await get(
      'https://query.wikidata.org/sparql',
      { query, format: 'json' },
      'p18.json',
    ),
  );
  const titles = [
    ...new Set([...p18.values()].flatMap((files) => [...files])),
  ].sort();
  const mediaIds = new Set<string>();
  for (const [i, batch] of batches(titles, 25).entries()) {
    const pages = infoPages(
      await get(
        commons,
        {
          action: 'query',
          prop: 'imageinfo',
          titles: batch.join('|'),
          iiprop: 'url|mime|size|sha1|timestamp|extmetadata',
          format: 'json',
          formatversion: '2',
          maxlag: '5',
        },
        'info-' + i + '.json',
      ),
    );
    for (const page of pages) if (page.pageid) mediaIds.add('M' + page.pageid);
  }
  for (const [i, batch] of batches([...mediaIds].sort(), 40).entries()) {
    await get(
      commons,
      {
        action: 'wbgetentities',
        props: 'claims',
        ids: batch.join('|'),
        format: 'json',
        maxlag: '5',
      },
      'claims-' + i + '.json',
    );
  }
}

function mediaEntities(input: unknown) {
  const entity = z.object({
    claims: z.record(z.string(), z.unknown()).optional(),
    statements: z.record(z.string(), z.unknown()).optional(),
    missing: z.unknown().optional(),
  });
  return Object.entries(
    z.object({ entities: z.record(z.string(), entity) }).parse(input).entities,
  ).map(
    ([id, item]) =>
      [id, depicts((item.statements ?? item.claims)?.P180 ?? [])] as const,
  );
}

export type Reason = Rejection | 'no-p18';
export type Row = { id: string; qid: string } & (
  { candidate: Candidate } | { reason: Reason }
);

export async function audit(folder: string): Promise<Row[]> {
  const read = async (file: string): Promise<unknown> => {
    const value = JSON.parse(await readFile(join(folder, file), 'utf8'));
    if (!value || value.error || value.warnings || value.continue)
      throw new Error('Incomplete capture: ' + file);
    return value;
  };
  const images = parseP18(await read('p18.json'));
  const files = (await readdir(folder)).sort();
  const pages = new Map<string, ReturnType<typeof infoPages>[number]>();
  const depictions = new Map<string, string[]>();
  for (const file of files) {
    if (/^info-\d+\.json$/.test(file))
      for (const page of infoPages(await read(file)))
        pages.set(commonsTitle(page.title), page);
    if (/^claims-\d+\.json$/.test(file))
      for (const [id, clauses] of mediaEntities(await read(file)))
        depictions.set(id, clauses);
  }
  // A missing API batch is a failed refresh. A returned missing page or
  // MediaInfo without claims is a legitimate row-level placeholder.
  for (const titles of images.values()) {
    for (const title of titles) {
      const page = pages.get(title);
      if (!page || (page.pageid && !depictions.has('M' + page.pageid)))
        throw new Error('Missing capture data for ' + title);
    }
  }
  return subjects
    .map<Row>(({ id, qid }) => {
      const titles = [...images.get(qid)!].sort();
      if (!titles.length) return { id, qid, reason: 'no-p18' };
      const reviews = titles.map((title) => {
        const page = pages.get(title);
        return reviewCandidate(
          qid,
          title,
          page,
          depictions.get('M' + page?.pageid) ?? [],
          qids,
        );
      });
      const chosen = reviews.find((entry) => 'candidate' in entry);
      if (chosen) return { id, qid, ...chosen };
      const reason = (
        ['rights-uncertain', 'breed-unconfirmed', 'unavailable-file'] as const
      ).find((code) =>
        reviews.some((entry) => 'reason' in entry && entry.reason === code),
      )!;
      return { id, qid, reason };
    })
    .sort((a, b) => a.id.localeCompare(b.id, 'en'));
}
