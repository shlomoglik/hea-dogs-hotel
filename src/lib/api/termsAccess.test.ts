import { termsAccess } from './termsAccess';
import { changeTerms, draftFields } from '../boarding/terms';

test('read, editing, publication and policy are independent', () => {
  expect(() => termsAccess({ capabilities: [] })).toThrow();
  expect(() => termsAccess({ capabilities: ['termsPublish'] })).toThrow();
  expect(termsAccess({ capabilities: ['termsRead', 'termsEdit'] })).toEqual({
    canEdit: true,
    canPublish: false,
    canSetPolicy: false,
  });
  expect(termsAccess({ capabilities: ['termsRead', 'termsPublish'] })).toEqual({
    canEdit: false,
    canPublish: true,
    canSetPolicy: false,
  });
  expect(termsAccess({ capabilities: ['termsRead', 'termsPolicy'] })).toEqual({
    canEdit: false,
    canPublish: false,
    canSetPolicy: true,
  });
});

test('drafts preserve exact text, reject invalid Unicode and constrain version paths', () => {
  const text = '  טקסט בדיקה \r\n 🐾  ';
  expect(draftFields.parse({ version: 'he-1.2', text }).text).toBe(text);
  for (const bad of [' ', '\n', 'x'.repeat(100001), '\uD800'])
    expect(draftFields.safeParse({ version: 'v1', text: bad }).success).toBe(
      false,
    );
  for (const version of ['', '../invalid', '.bad', 'a/b', 'v'.repeat(81)])
    expect(draftFields.safeParse({ version, text }).success).toBe(false);
});

test('activation and policy changes cannot smuggle each other or write audit fields', () => {
  const publish = {
    action: 'activate',
    version: 'v1',
    locale: 'he',
    digest: 'a'.repeat(64),
    policyRevision: null,
    draftRevision: '1:2',
  };
  const policy = {
    action: 'setRequired',
    policyRevision: '3:4',
    required: true,
  };
  for (const valid of [policy, publish])
    expect(changeTerms.safeParse(valid).success).toBe(true);
  for (const invalid of [
    { ...policy, required: 'false' },
    { ...policy, canPublish: true },
    { ...policy, locale: 'he' },
    { ...publish, required: true },
    { ...publish, text: 'replacement' },
    { ...publish, actorId: 'other' },
    { ...publish, at: new Date().toISOString() },
    { ...publish, draftRevision: undefined },
  ])
    expect(changeTerms.safeParse(invalid).success).toBe(false);
});
