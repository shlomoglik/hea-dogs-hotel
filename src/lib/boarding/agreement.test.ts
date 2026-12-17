import { acceptance, evidence, matchesCopy, type ICopy } from './agreement';
const copy: ICopy = {
  locale: 'he',
  version: 'he-1',
  text: 'בדיקה',
  digest: 'a'.repeat(64),
};
const ref = { locale: copy.locale, version: copy.version, digest: copy.digest };
test('a selection applies to exactly one language, version and digest', () => {
  expect(matchesCopy(copy, ref)).toBe(true);
  expect(matchesCopy(copy, { ...ref, locale: 'en' })).toBe(false);
  expect(matchesCopy(copy, { ...ref, version: 'he-2' })).toBe(false);
  expect(matchesCopy(copy, { ...ref, digest: 'b'.repeat(64) })).toBe(false);
  expect(matchesCopy(null, ref)).toBe(false);
  expect(matchesCopy(copy)).toBe(false);
});
test('the client cannot add a timestamp, path components or approval metadata', () => {
  expect(acceptance.safeParse(ref).success).toBe(true);
  for (const fields of [
    { version: '../v1' },
    { version: '..' },
    { digest: 'xyz' },
    { approved: true },
    { at: '2026-01-01T00:00:00.000Z' },
  ])
    expect(acceptance.safeParse({ ...ref, ...fields }).success).toBe(false);
  expect(evidence.safeParse(ref).success).toBe(false);
  expect(
    evidence.safeParse({ ...ref, at: '2026-01-01T00:00:00.000Z' }).success,
  ).toBe(true);
});
