import {
  roleFor,
  reviewerIds,
  browserSettings,
  demoProject,
  serverTarget,
  stagingProject,
} from './target';

const stage = { HEA_RUNTIME_PROJECT: stagingProject };
const web = {
  projectId: stagingProject,
  appId: '1:100:web:abc123',
  authDomain: stagingProject + '.firebaseapp.com',
  apiKey: 'synthetic-browser-setting',
};
const build = {
  HEA_BUILD_PROJECT: stagingProject,
  FIREBASE_WEBAPP_CONFIG: JSON.stringify({ ...web, other: 'unrelated' }),
};
const pair = {
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180',
};

test('Only the Web Auth allowlist enters the build, with no runtime flags or roles', () => {
  expect(
    browserSettings({ ...build, HEA_STAGING_ADMIN_UIDS: 'synthetic' }),
  ).toEqual({
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: stagingProject,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: web.authDomain,
    NEXT_PUBLIC_FIREBASE_API_KEY: web.apiKey,
    NEXT_PUBLIC_FIREBASE_APP_ID: web.appId,
  });
  expect(browserSettings(stage)).toEqual({});
  expect(
    browserSettings({ NEXT_PUBLIC_FIREBASE_PROJECT_ID: demoProject }),
  ).toEqual({});
});

test('Reject missing or mixed Web App data including another environment’s public key', () => {
  for (const vars of [
    { HEA_BUILD_PROJECT: stagingProject },
    { ...build, HEA_BUILD_PROJECT: 'unrelated' },
    { ...build, FIREBASE_WEBAPP_CONFIG: 'not-json' },
    {
      ...build,
      FIREBASE_WEBAPP_CONFIG: JSON.stringify({ ...web, projectId: 'other' }),
    },
    {
      ...build,
      FIREBASE_WEBAPP_CONFIG: JSON.stringify({
        ...web,
        authDomain: 'other.firebaseapp.com',
      }),
    },
    { ...build, NEXT_PUBLIC_FIREBASE_API_KEY: 'unrelated' },
    { ...build, NEXT_PUBLIC_FIREBASE_PROJECT_ID: demoProject },
    { NEXT_PUBLIC_FIREBASE_PROJECT_ID: stagingProject },
    { ...build, ...pair },
  ])
    expect(() => browserSettings(vars)).toThrow();
});

test('Staging requires the matching runtime and refuses key overrides and mixed projects', () => {
  expect(serverTarget(stagingProject, stage).mode).toBe('staging');
  expect(serverTarget('unrelated', {}).mode).toBe('legacy');
  for (const other of [undefined, demoProject, 'unrelated'])
    expect(() => serverTarget(other, stage)).toThrow();
  for (const vars of [
    {},
    { ...stage, FIREBASE_ADMIN_PRIVATE_KEY: 'synthetic' },
    {
      ...stage,
      K_SERVICE: 'managed',
      GOOGLE_APPLICATION_CREDENTIALS: '/tmp/unexpected',
    },
    { ...stage, FIREBASE_CONFIG: '{"projectId":"unrelated"}' },
    { ...stage, GOOGLE_CLOUD_PROJECT: 'unrelated' },
    { ...stage, GCLOUD_PROJECT: demoProject },
    { ...stage, ...pair },
    { ...stage, FIRESTORE_EMULATOR_HOST: pair.FIRESTORE_EMULATOR_HOST },
  ])
    expect(() => serverTarget(stagingProject, vars)).toThrow();
});

test('The emulator pair remains inseparable and scoped to the demo project', () => {
  expect(serverTarget(demoProject, pair).mode).toBe('emulator');
  expect(() => serverTarget('other', pair)).toThrow();
  expect(() => serverTarget('demo-unrelated', pair)).toThrow();
  for (const field of Object.keys(pair)) {
    for (const host of [undefined, 'localhost:8888', '192.0.2.30:9099'])
      expect(() =>
        serverTarget(demoProject, { ...pair, [field]: host }),
      ).toThrow();
  }
});

test('Staging shares no staff or administrator grants with another project', () => {
  const env = {
    ADMIN_UIDS: 'old-owner',
    STAFF_UIDS: 'old-staff',
    HEA_STAGING_ADMIN_UIDS: 'stage-owner',
    HEA_STAGING_STAFF_UIDS: 'stage-staff, second-desk',
  };
  const current = { ...env, ...stage };
  expect(roleFor('old-owner', current)).toBe('customer');
  expect(roleFor('old-staff', current)).toBe('customer');
  expect(roleFor('stage-owner', current)).toBe('admin');
  expect(roleFor('second-desk', current)).toBe('staff');
  expect(roleFor('stage-owner', env)).toBe('customer');
  expect(roleFor('old-owner', env)).toBe('admin');
  expect(roleFor('stage-staff', stage)).toBe('customer');
  expect(reviewerIds(current)).toEqual([
    'second-desk',
    'stage-owner',
    'stage-staff',
  ]);
  expect(reviewerIds(env)).toEqual(['old-owner', 'old-staff']);
  expect(reviewerIds({ ...env, STAFF_UIDS: 'old-owner, , old-owner' })).toEqual(
    ['old-owner'],
  );
  expect(reviewerIds({ ...stage, ADMIN_UIDS: 'old-owner' })).toEqual([]);
});
