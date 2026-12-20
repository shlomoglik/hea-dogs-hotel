import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import type { Row } from './capture';
import {
  candidateSchema,
  licenseNames,
  maxOriginalBytes,
  maxThumbnailBytes,
  thumbnailSize,
  type Candidate,
} from './metadata';

const digest = (algorithm: 'sha1' | 'sha256', input: string | Buffer) =>
  createHash(algorithm).update(input).digest('hex');

const id = z
  .string()
  .regex(/^breed-[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(80);
const key = z.object({ id, qid: z.string().regex(/^Q[1-9]\d*$/) });
const asset = z.strictObject({
  file: z.string().regex(/^breed-[a-z0-9]+(?:-[a-z0-9]+)*\.webp$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().positive().max(maxThumbnailBytes),
  width: z.number().int().positive().max(thumbnailSize),
  height: z.number().int().positive().max(thumbnailSize),
});
const rowSchema = z.discriminatedUnion('kind', [
  key.strict().extend({
    kind: z.literal('placeholder'),
    reason: z.enum([
      'no-p18',
      'unavailable-file',
      'rights-uncertain',
      'breed-unconfirmed',
    ]),
  }),
  key.strict().extend({
    kind: z.literal('local-image'),
    source: candidateSchema,
    asset,
    changes: z.literal(
      'Resized to fit 240 × 240; converted to WebP; metadata removed.',
    ),
  }),
]);
const releaseSchema = z
  .strictObject({
    format: z.literal(1),
    catalogVersion: z.number().int().positive(),
    rows: z.array(rowSchema).min(1),
  })
  .refine(
    ({ rows }) =>
      new Set(rows.map(({ id }) => id)).size === rows.length &&
      new Set(rows.map(({ qid }) => qid)).size === rows.length &&
      rows.every(
        (row) =>
          row.kind === 'placeholder' ||
          (row.source.qid === row.qid && row.asset.file === row.id + '.webp'),
      ),
  );
type Release = z.output<typeof releaseSchema>;
type ReleaseRow = Release['rows'][number];
const directoryName = /^release-[a-f0-9]{64}$/;
const missing = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

export async function makeThumbnail(candidate: Candidate, original: Buffer) {
  if (
    original.length > maxOriginalBytes ||
    original.length !== candidate.originalBytes ||
    digest('sha1', original) !== candidate.originalSha1
  )
    throw new Error('Original revision or size changed');
  const input = sharp(original, {
    limitInputPixels: 25_000_000,
    failOn: 'warning',
  });
  const metadata = await input.metadata();
  const expected = candidate.mime.split('/')[1];
  if (metadata.format !== expected || (metadata.pages ?? 1) !== 1)
    throw new Error('Unexpected image format or animation');
  const { data, info } = await input
    .autoOrient()
    .resize(thumbnailSize, thumbnailSize, {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 78, effort: 4 })
    .toBuffer({ resolveWithObject: true });
  if (data.length > maxThumbnailBytes)
    throw new Error('Thumbnail exceeds byte limit');
  return { data, info };
}

async function validAsset(
  directory: string,
  row: Extract<ReleaseRow, { kind: 'local-image' }>,
) {
  const data = await readFile(join(directory, row.asset.file)).catch(
    (error: unknown) => {
      if (!missing(error)) throw error;
      return null;
    },
  );
  return (
    data?.length === row.asset.bytes &&
    digest('sha256', data) === row.asset.sha256
  );
}

export async function readLocalThumbnail(directory: string, row: ReleaseRow) {
  if (row.kind === 'local-image' && (await validAsset(directory, row))) {
    return {
      file: row.asset.file,
      author: row.source.author,
      license: licenseNames[row.source.licenseUrl],
      licenseUrl: row.source.licenseUrl,
      sourceUrl: row.source.sourceUrl,
      changes: row.changes,
    };
  }
  return { file: '/hea.svg' };
}

export async function readRelease(root: string, directory: string) {
  if (!directoryName.test(directory))
    throw new Error('Invalid release directory');
  const path = join(root, directory);
  const body = await readFile(join(path, 'manifest.json'), 'utf8');
  if ('release-' + digest('sha256', body) !== directory)
    throw new Error('Manifest checksum differs');
  const release = releaseSchema.parse(JSON.parse(body));
  for (const row of release.rows)
    if (row.kind === 'local-image' && !(await validAsset(path, row)))
      throw new Error('Missing or modified thumbnail: ' + row.id);
  return release;
}

export async function readActive(root: string) {
  const name = (await readFile(join(root, 'active.txt'), 'utf8')).trim();
  return { name, release: await readRelease(root, name) };
}

export async function publishRelease(
  root: string,
  catalogVersion: number,
  rows: Row[],
  download: (candidate: Candidate) => Promise<Buffer>,
  reuseRoot?: string,
) {
  await mkdir(root, { recursive: true });
  const previousPointer = await readFile(
    join(root, 'active.txt'),
    'utf8',
  ).catch((error: unknown) => {
    if (!missing(error)) throw error;
    return undefined;
  });
  const previous = previousPointer
    ? await readRelease(root, previousPointer.trim())
    : undefined;
  const reuse = reuseRoot ? await readActive(reuseRoot) : undefined;
  const reusable = new Map(reuse?.release.rows.map((row) => [row.id, row]));
  const stage = await mkdtemp(join(root, '.stage-'));
  try {
    const entries: ReleaseRow[] = [];
    for (const row of [...rows].sort((a, b) =>
      a.id.localeCompare(b.id, 'en'),
    )) {
      const identity = key.parse(row);
      if ('reason' in row) {
        entries.push({ ...identity, kind: 'placeholder', reason: row.reason });
        continue;
      }
      const source = candidateSchema.parse(row.candidate);
      const file = identity.id + '.webp';
      const cached = reusable.get(identity.id);
      if (
        reuseRoot &&
        reuse &&
        cached?.kind === 'local-image' &&
        JSON.stringify(cached.source) === JSON.stringify(source)
      ) {
        const data = await readFile(join(reuseRoot, reuse.name, file));
        if (digest('sha256', data) !== cached.asset.sha256)
          throw new Error('Reused thumbnail changed');
        await writeFile(join(stage, file), data, { flag: 'wx' });
        entries.push(cached);
        continue;
      }
      const { data, info } = await makeThumbnail(
        source,
        await download(source),
      );
      await writeFile(join(stage, file), data, { flag: 'wx' });
      entries.push({
        ...identity,
        kind: 'local-image',
        source,
        asset: {
          file,
          sha256: digest('sha256', data),
          bytes: data.length,
          width: info.width,
          height: info.height,
        },
        changes:
          'Resized to fit 240 × 240; converted to WebP; metadata removed.',
      });
    }
    const manifest = releaseSchema.parse({
      format: 1,
      catalogVersion,
      rows: entries,
    });
    if (previous) {
      const byId = new Map(manifest.rows.map((row) => [row.id, row]));
      if (
        catalogVersion < previous.catalogVersion ||
        previous.rows.some((old) => {
          const next = byId.get(old.id);
          return (
            !next ||
            next.qid !== old.qid ||
            (old.kind === 'local-image' && next.kind !== 'local-image')
          );
        })
      )
        throw new Error(
          'Refresh loses a prior identity or photo. Review the change separately.',
        );
    }
    const body = JSON.stringify(manifest, null, 2) + '\n';
    const directory = 'release-' + digest('sha256', body);
    await writeFile(join(stage, 'manifest.json'), body, { flag: 'wx' });
    try {
      await rename(stage, join(root, directory));
    } catch (error) {
      if (
        !['ENOTEMPTY', 'EEXIST'].includes(
          (error as NodeJS.ErrnoException).code ?? '',
        )
      )
        throw error;
    }
    await readRelease(root, directory);
    const pointer = join(stage + '.active');
    try {
      await writeFile(pointer, directory + '\n', { flag: 'wx' });
      await rename(pointer, join(root, 'active.txt'));
    } finally {
      await rm(pointer, { force: true });
    }
    return { directory, manifest };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
