import { demoProject, stagingProject } from '../firebase/target';
import { termsAccess } from './termsAccess';
import { changeTerms, draftFields } from '../boarding/terms';

const env = {
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180',
  GCLOUD_PROJECT: demoProject,
  HEA_DEMO_TERMS_PUBLISHER_UIDS: 'other, demo-publisher',
};
const actor = { uid: 'demo-publisher', role: 'admin' } as const;

test('publishing needs the manager role and an explicit, exact local grant', () => {
  expect(termsAccess(actor, demoProject, env).canPublish).toBe(true);
  for (const role of ['staff', 'customer'] as const)
    expect(() => termsAccess({ ...actor, role }, demoProject, env)).toThrow();
  for (const ids of [undefined, '', '*', 'demo-publisher-other', 'demo'])
    expect(
      termsAccess(actor, demoProject, {
        ...env,
        HEA_DEMO_TERMS_PUBLISHER_UIDS: ids,
      }).canPublish,
    ).toBe(false);
});

test('terms management is closed outside the demo project and loopback pair', () => {
  for (const project of [stagingProject, 'other', 'demo-other', ''])
    expect(() => termsAccess(actor, project, env)).toThrow();
  for (const override of [
    { FIREBASE_AUTH_EMULATOR_HOST: '' },
    { FIRESTORE_EMULATOR_HOST: 'localhost:8180' },
    { GCLOUD_PROJECT: 'other' },
    { HEA_RUNTIME_PROJECT: stagingProject },
  ])
    expect(() =>
      termsAccess(actor, demoProject, { ...env, ...override }),
    ).toThrow();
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
