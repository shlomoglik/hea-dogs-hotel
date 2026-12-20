import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { depicts, reviewCandidate, type Candidate } from './metadata';
import { publishRelease, readActive, readLocalThumbnail } from './release';

const title = 'File:Demo breed.jpg';
const qid = 'Q900001';
const license = 'https://creativecommons.org/licenses/by-sa/4.0/';
const qids = new Set([qid, 'Q900002']);

function file(changes: Record<string, unknown> = {}) {
  return {
    title,
    pageid: 1234,
    imageinfo: [
      {
        url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Demo_breed.jpg?utm_source=commons',
        descriptionurl:
          'https://commons.wikimedia.org/wiki/File:Demo_breed.jpg',
        sha1: 'a'.repeat(40),
        timestamp: '2026-01-01T00:00:00Z',
        size: 122,
        mime: 'image/jpeg',
        extmetadata: Object.fromEntries(
          Object.entries({
            Artist:
              '<a href="https://commons.wikimedia.org/wiki/User:Demo">Demo photographer</a>',
            Credit: '<span class="int-own-work" lang="en">Own work</span>',
            LicenseShortName: 'CC BY-SA 4.0',
            LicenseUrl: license,
            Copyrighted: 'True',
            AttributionRequired: 'true',
            Restrictions: '',
            ...changes,
          }).map(([k, value]) => [k, { value }]),
        ),
      },
    ],
  };
}

test('requires exact Commons breed corroboration and preserves safe attribution', () => {
  const reviewed = reviewCandidate(qid, title, file(), [qid], qids);
  expect(reviewed).toMatchObject({
    candidate: {
      qid,
      author: 'Demo photographer',
      licenseUrl: license,
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Demo_breed.jpg',
      originalUrl:
        'https://upload.wikimedia.org/wikipedia/commons/a/ab/Demo_breed.jpg',
      originalSha1: 'a'.repeat(40),
    },
  });
  expect(reviewCandidate(qid, title, file(), [], qids)).toEqual({
    reason: 'breed-unconfirmed',
  });
  expect(reviewCandidate(qid, title, file(), [qid, 'Q900002'], qids)).toEqual({
    reason: 'breed-unconfirmed',
  });
  expect(reviewCandidate(qid, title, { missing: true }, [qid], qids)).toEqual({
    reason: 'unavailable-file',
  });
  const expected = {
    mainsnak: { datavalue: { value: { 'entity-type': 'item', id: qid } } },
  };
  expect(
    depicts([
      { ...expected, rank: 'deprecated' },
      { ...expected, rank: 'preferred' },
    ]),
  ).toEqual([qid]);
});

test.each([
  { LicenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/' },
  { LicenseUrl: 'https://creativecommons.org/licenses/by-nd/4.0/' },
  { LicenseUrl: 'https://creativecommons.org.invalid/licenses/by-sa/4.0/' },
  { LicenseShortName: 'CC BY 4.0' },
  { LicenseShortName: 'Public domain', LicenseUrl: '' },
  { Restrictions: 'personality rights' },
  { Permission: 'Request further permission' },
  { Attribution: 'Use a prominent approved credit line' },
  { Credit: 'Source unknown' },
  { Artist: '<a href="https://commons.wikimedia.org"><b>Unknown</b></a>' },
  { Artist: '' },
])('falls back for ambiguous or prohibited reuse %#', (fields) => {
  expect(reviewCandidate(qid, title, file(fields), [qid], qids)).toEqual({
    reason: 'rights-uncertain',
  });
});

test('accepts only explicit CC0 for non-copyrighted photo candidates', () => {
  expect(
    reviewCandidate(
      qid,
      title,
      file({
        Copyrighted: 'False',
        LicenseShortName: 'CC0',
        LicenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
        AttributionRequired: 'false',
      }),
      [qid],
      qids,
    ),
  ).toHaveProperty('candidate');
});

test('reproducible local release, failed refresh and missing-asset fallback without networking', async () => {
  const root = await mkdtemp(join(tmpdir(), 'hea-demo-thumbnails-'));
  try {
    const original = await sharp({
      create: { width: 400, height: 300, channels: 3, background: '#123456' },
    })
      .jpeg()
      .toBuffer();
    const decision = reviewCandidate(qid, title, file(), [qid], qids);
    if (!('candidate' in decision)) throw new Error('Fixture is invalid');
    const candidate: Candidate = {
      ...decision.candidate,
      originalBytes: original.length,
      originalSha1: createHash('sha1').update(original).digest('hex'),
    };
    const row = { id: 'breed-wd-q900001', qid, candidate };
    const fallback = {
      id: 'breed-wd-q900002',
      qid: 'Q900002',
      reason: 'no-p18' as const,
    };
    const originalRelease = await publishRelease(
      root,
      2,
      [row, fallback],
      async () => original,
    );
    const same = await publishRelease(
      root,
      2,
      [fallback, row],
      async () => original,
    );
    expect(same).toEqual(originalRelease);
    const active = await readFile(join(root, 'active.txt'), 'utf8');
    const release = await readActive(root);
    expect(release.name).toBe(originalRelease.directory);
    const asset = release.release.rows[0];
    expect(asset).toMatchObject({
      kind: 'local-image',
      asset: { file: 'breed-wd-q900001.webp', width: 240, height: 180 },
    });
    const directory = join(root, release.name);
    expect(await readLocalThumbnail(directory, asset)).toMatchObject({
      licenseUrl: license,
      license: 'CC BY-SA 4.0',
      author: 'Demo photographer',
    });
    await expect(
      publishRelease(root, 2, [row, fallback], async () => {
        throw new Error('synthetic download failure');
      }),
    ).rejects.toThrow('download failure');
    await expect(
      publishRelease(root, 2, [row, fallback], async () =>
        Buffer.alloc(original.length),
      ),
    ).rejects.toThrow('revision or size changed');
    await expect(
      publishRelease(root, 2, [fallback], async () => original),
    ).rejects.toThrow('loses a prior identity');
    expect(await readFile(join(root, 'active.txt'), 'utf8')).toBe(active);
    expect(await readActive(root)).toEqual(release);
    await unlink(join(directory, 'breed-wd-q900001.webp'));
    expect(await readLocalThumbnail(directory, asset)).toEqual({
      file: '/hea.svg',
    });
    await expect(readActive(root)).rejects.toThrow(
      'Missing or modified thumbnail',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('verifies the committed full snapshot and asset bytes offline', async () => {
  const root = join(process.cwd(), 'src/lib/boarding/data/breed-thumbnails');
  const { name, release } = await readActive(root);
  expect(release.catalogVersion).toBe(2);
  expect(release.rows).toHaveLength(306);
  const photos = release.rows.filter((row) => row.kind === 'local-image');
  expect(photos).toHaveLength(74);
  const photo = photos.find(({ id }) => id === 'breed-labrador-retriever')!;
  expect(await readLocalThumbnail(join(root, name), photo)).toMatchObject({
    file: 'breed-labrador-retriever.webp',
    author: 'SixtyWeb',
    license: 'CC BY-SA 3.0',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Yellow_Labrador_Retriever_2.jpg',
  });
});
