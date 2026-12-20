import { z } from 'zod';
import snapshot from '../breed-catalog/wikidata.snapshot.json';

const seedQids = {
  'breed-beagle': 'Q21102',
  'breed-dachshund': 'Q29099',
  'breed-french-bulldog': 'Q29149',
  'breed-german-shepherd': 'Q38280',
  'breed-golden-retriever': 'Q38686',
  'breed-labrador-retriever': 'Q38726',
  'breed-shih-tzu': 'Q39357',
  'breed-yorkshire-terrier': 'Q39330',
} as const;

export function catalogQid(id: string) {
  const seed = seedQids[id as keyof typeof seedQids];
  const wikidata = /^breed-wd-(q[1-9]\d*)$/.exec(id)?.[1]?.toUpperCase();
  if (seed) return seed;
  if (wikidata && snapshot.some((row) => row.qid === wikidata)) return wikidata;
  throw new Error('Missing Wikidata identity for ' + id);
}

export const maxOriginalBytes = 8 * 1024 * 1024;
export const maxThumbnailBytes = 50 * 1024;
export const thumbnailSize = 240;

export const licenseNames = {
  'https://creativecommons.org/publicdomain/zero/1.0/': 'CC0 1.0',
  'https://creativecommons.org/licenses/by/3.0/': 'CC BY 3.0',
  'https://creativecommons.org/licenses/by/4.0/': 'CC BY 4.0',
  'https://creativecommons.org/licenses/by-sa/3.0/': 'CC BY-SA 3.0',
  'https://creativecommons.org/licenses/by-sa/4.0/': 'CC BY-SA 4.0',
} as const;

function httpsUrl(value: string, hostname: string) {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.host !== hostname ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new Error('Unexpected provenance URL');
  return url;
}

export function commonsTitle(value: string) {
  const title = value.replaceAll('_', ' ').normalize('NFC');
  return z
    .string()
    .regex(/^File:[^|<>\p{C}]+$/u)
    .max(255)
    .parse(title);
}

const plainAuthor = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[^<>&\p{C}]+$/u);
const mediaRevision = z.string().regex(/^[a-f0-9]{40}$/);
const subject = z.string().regex(/^Q[1-9]\d*$/);
const mime = z.enum(['image/jpeg', 'image/png', 'image/webp']);
const licenseUrl = z.enum(
  Object.keys(licenseNames) as [keyof typeof licenseNames],
);
export const candidateSchema = z
  .strictObject({
    title: z.string().refine((value) => {
      try {
        return commonsTitle(value) === value;
      } catch {
        return false;
      }
    }),
    qid: subject,
    mediaId: z.string().regex(/^M[1-9]\d*$/),
    sourceUrl: z.url(),
    originalUrl: z.url(),
    originalSha1: mediaRevision,
    uploadedAt: z.iso.datetime(),
    originalBytes: z.number().int().positive().max(maxOriginalBytes),
    mime,
    author: plainAuthor,
    licenseUrl,
  })
  .superRefine((candidate, ctx) => {
    try {
      const source = httpsUrl(candidate.sourceUrl, 'commons.wikimedia.org');
      const original = httpsUrl(candidate.originalUrl, 'upload.wikimedia.org');
      if (
        source.search ||
        original.search ||
        !source.pathname.startsWith('/wiki/') ||
        commonsTitle(decodeURIComponent(source.pathname.slice(6))) !==
          candidate.title ||
        !/^\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\//.test(
          original.pathname,
        ) ||
        commonsTitle(
          'File:' +
            decodeURIComponent(original.pathname.split('/').at(-1) ?? ''),
        ) !== candidate.title
      )
        throw new Error('File URL does not match its Commons title');
    } catch {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid Commons file provenance',
      });
    }
  });
export type Candidate = z.output<typeof candidateSchema>;

const infoSchema = z.object({
  url: z.url(),
  descriptionurl: z.url(),
  sha1: mediaRevision,
  timestamp: z.iso.datetime(),
  size: z.number().int().positive().max(maxOriginalBytes),
  mime,
  extmetadata: z.record(z.string(), z.unknown()),
});
const fileSchema = z.object({
  pageid: z.number().int().positive(),
  title: z.string(),
  imageinfo: z.tuple([infoSchema]),
});

export type Rejection =
  'unavailable-file' | 'rights-uncertain' | 'breed-unconfirmed';
export type PhotoReview = { candidate: Candidate } | { reason: Rejection };

function authorText(raw: string) {
  // Handle Commons' plain usernames and simple author links only.
  // Reject nested markup, HTML entities and control characters.
  const link = /^<a\b[^<>]*>([^<>]+)<\/a>$/iu.exec(raw.trim());
  return plainAuthor.parse((link?.[1] ?? raw).trim());
}

export function reviewCandidate(
  qid: string,
  title: string,
  page: unknown,
  depicted: string[],
  catalogIds: ReadonlySet<string>,
): PhotoReview {
  const parsed = fileSchema.safeParse(page);
  if (!parsed.success || commonsTitle(parsed.data.title) !== title)
    return { reason: 'unavailable-file' };
  if (
    !depicted.includes(qid) ||
    depicted.some((id) => id !== qid && catalogIds.has(id))
  )
    return { reason: 'breed-unconfirmed' };

  const file = parsed.data;
  const [image] = file.imageinfo;
  const field = (key: string) => {
    const entry = image.extmetadata[key];
    return entry === undefined
      ? ''
      : z.object({ value: z.string() }).parse(entry).value.trim();
  };
  try {
    const raw = new URL(field('LicenseUrl'));
    if (
      !['http:', 'https:'].includes(raw.protocol) ||
      raw.host !== 'creativecommons.org' ||
      raw.search ||
      raw.hash ||
      raw.username ||
      raw.password
    )
      throw new Error('Untrusted license');
    const license = licenseUrl.parse(
      'https://creativecommons.org' + raw.pathname.replace(/\/?$/, '/'),
    );
    const cc0 =
      license === 'https://creativecommons.org/publicdomain/zero/1.0/';
    if (
      !(
        field('LicenseShortName') === licenseNames[license] ||
        (cc0 && field('LicenseShortName') === 'CC0')
      ) ||
      (cc0
        ? field('Copyrighted').toLowerCase() !== 'false'
        : field('AttributionRequired').toLowerCase() !== 'true') ||
      field('Restrictions') ||
      field('Permission') ||
      field('Attribution') ||
      field('CopyrightNotice') ||
      field('LicenseDisclaimer') ||
      !/^(?:Own work|<span class="int-own-work" lang="en">Own work<\/span>)$/i.test(
        field('Credit'),
      )
    )
      throw new Error('The reuse conditions are ambiguous');

    const original = httpsUrl(image.url, 'upload.wikimedia.org');
    original.search = '';
    return {
      candidate: candidateSchema.parse({
        title,
        qid,
        mediaId: 'M' + file.pageid,
        sourceUrl: image.descriptionurl,
        originalUrl: original.href,
        originalSha1: image.sha1,
        uploadedAt: image.timestamp,
        originalBytes: image.size,
        mime: image.mime,
        author: authorText(field('Artist')),
        licenseUrl: license,
      }),
    };
  } catch {
    return { reason: 'rights-uncertain' };
  }
}

export function depicts(clauses: unknown) {
  const statement = z.object({
    rank: z.enum(['normal', 'preferred']),
    mainsnak: z.object({
      datavalue: z.object({
        value: z.object({ 'entity-type': z.literal('item'), id: subject }),
      }),
    }),
  });
  return z
    .array(z.unknown())
    .parse(clauses)
    .flatMap((row) => {
      const parsed = statement.safeParse(row);
      return parsed.success ? [parsed.data.mainsnak.datavalue.value.id] : [];
    });
}
