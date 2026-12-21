import { readFileSync } from 'node:fs';
import { assertLocalAdc, checkStaging, StagingError } from './check';
import { stagingProject as id } from '../../src/lib/firebase/target';

test('Local ADC must be keyless and any delegation must stay in Staging', () => {
  const user = { type: 'authorized_user' };
  const delegation = {
    type: 'impersonated_service_account',
    source_credentials: user,
    service_account_impersonation_url:
      'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/demo@' +
      id +
      '.iam.gserviceaccount.com:generateAccessToken',
  };
  for (const credentials of [
    user,
    { ...user, quota_project_id: id },
    delegation,
  ])
    expect(() => assertLocalAdc(JSON.stringify(credentials))).not.toThrow();
  for (const credentials of [
    { type: 'service_account' },
    { ...user, private_key: 'synthetic' },
    { ...user, quota_project_id: 'another' },
    { ...delegation, source_credentials: { type: 'service_account' } },
    {
      ...delegation,
      service_account_impersonation_url:
        delegation.service_account_impersonation_url.replace(id, 'another'),
    },
    {
      ...delegation,
      service_account_impersonation_url: 'https://example.test',
    },
  ])
    expect(() => assertLocalAdc(JSON.stringify(credentials))).toThrow(
      StagingError,
    );
  expect(() => assertLocalAdc('synthetic invalid')).toThrow(
    /^Expected keyless Staging ADC\. Follow docs\/staging\.md to sign in again\.$/,
  );
});

const resource = 'projects/' + id;
const local = readFileSync('firestore.rules', 'utf8');
const app = { state: 'ACTIVE', projectId: id, appId: '1:1234:web:abcd' };
const config = {
  ...app,
  authDomain: id + '.firebaseapp.com',
  apiKey: 'synthetic-browser-setting',
};
const rulesName = resource + '/rulesets/demo-rule';
const email = { enabled: true, passwordRequired: true };
const defaults: Record<string, unknown> = {
  'Firebase project': { projectId: id, projectNumber: '1234', state: 'ACTIVE' },
  'Web Apps': { apps: [app] },
  'Web App config': config,
  'Authentication settings': {
    signIn: { email },
    authorizedDomains: ['localhost'],
  },
  'Default Firestore database': {
    name: resource + '/databases/(default)',
    type: 'FIRESTORE_NATIVE',
  },
  'Firestore rules release': { rulesetName: rulesName },
  'Firestore ruleset': { source: { files: [{ content: local }] } },
};
function fixture(overrides: Record<string, unknown> = {}) {
  const records = { ...defaults, ...overrides };
  return jest.fn(async (url: string, label: string) => {
    const target = new URL(url);
    expect(target.protocol).toBe('https:');
    expect([
      'firebase.googleapis.com',
      'firestore.googleapis.com',
      'identitytoolkit.googleapis.com',
      'firebaserules.googleapis.com',
    ]).toContain(target.hostname);
    expect(target.pathname).toContain('/' + resource);
    expect(target.pathname).not.toMatch(/documents|accounts|users/);
    return records[label];
  });
}
test('Inspect only metadata, including the exact released Firestore ruleset', async () => {
  const read = fixture();
  const checked = await checkStaging(read, local);
  expect(checked.web.NEXT_PUBLIC_FIREBASE_PROJECT_ID).toBe(id);
  expect(checked.localhost).toBe(true);
  expect(read.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    '/v1beta1/' + resource,
    '/v1beta1/' + resource + '/webApps',
    '/v1beta1/' + resource + '/webApps/1%3A1234%3Aweb%3Aabcd/config',
    '/admin/v2/' + resource + '/config',
    '/v1/' + resource + '/databases/(default)',
    '/v1/' + resource + '/releases/cloud.firestore',
    '/v1/' + rulesName,
  ]);
  expect(local).toContain('allow read, write: if false;');
});
test('A foreign project stops discovery at the first request', async () => {
  const read = fixture({
    'Firebase project': {
      projectId: 'another',
      projectNumber: '1234',
      state: 'ACTIVE',
    },
  });
  await expect(checkStaging(read, local)).rejects.toThrow(StagingError);
  expect(read).toHaveBeenCalledTimes(1);
});
test('Missing Web Apps and ambiguous or mismatched selections never fall back', async () => {
  const multiple = { apps: [app, { ...app, appId: '1:1234:web:abcd2' }] };
  for (const value of [
    {},
    multiple,
    { apps: [app], nextPageToken: 'next' },
    { apps: [{ ...app, appId: '1:9876:web:bad' }] },
  ]) {
    await expect(
      checkStaging(fixture({ 'Web Apps': value }), local),
    ).rejects.toThrow(StagingError);
  }
  await expect(
    checkStaging(fixture({ 'Web Apps': multiple }), local, app.appId),
  ).resolves.toMatchObject({ localhost: true });
  await expect(checkStaging(fixture(), local, 'other')).rejects.toThrow(
    StagingError,
  );
  await expect(
    checkStaging(
      fixture({ 'Web App config': { ...config, projectId: 'unrelated' } }),
      local,
    ),
  ).rejects.toThrow(StagingError);
});
test('Local email authentication accepts either password setting but requires enabled email', async () => {
  for (const accepted of [
    { enabled: true, passwordRequired: true },
    { enabled: true, passwordRequired: false },
    { enabled: true },
  ])
    await expect(
      checkStaging(
        fixture({ 'Authentication settings': { signIn: { email: accepted } } }),
        local,
      ),
    ).resolves.toMatchObject({ localhost: false });
  for (const wrong of [
    { enabled: false, passwordRequired: true },
    { enabled: false },
    {},
    { enabled: true, passwordRequired: 'false' },
    { enabled: true, passwordRequired: null },
  ])
    await expect(
      checkStaging(
        fixture({ 'Authentication settings': { signIn: { email: wrong } } }),
        local,
      ),
    ).rejects.toThrow(StagingError);
  await expect(
    checkStaging(
      fixture({ 'Authentication settings': { signIn: { email } } }),
      local,
    ),
  ).resolves.toMatchObject({ localhost: false });
  await expect(
    checkStaging(
      fixture({
        'Default Firestore database': {
          name: resource + '/databases/other',
          type: 'FIRESTORE_NATIVE',
        },
      }),
      local,
    ),
  ).rejects.toThrow(StagingError);
});
test('A rule mismatch or out-of-scope reference blocks startup without following another destination', async () => {
  for (const name of [
    'projects/other/rulesets/123',
    rulesName + '/../outside',
    'https://example.test/',
  ]) {
    const read = fixture({ 'Firestore rules release': { rulesetName: name } });
    await expect(checkStaging(read, local)).rejects.toThrow(StagingError);
    expect(read).toHaveBeenCalledTimes(6);
  }
  const permissive = {
    source: { files: [{ content: local.replace('if false', 'if true') }] },
  };
  await expect(
    checkStaging(fixture({ 'Firestore ruleset': permissive }), local),
  ).rejects.toThrow(StagingError);
});

test('Opted-in Staging checks provider, domain, exact bucket and exact Storage rules', async () => {
  const bucket = id + '.firebasestorage.app';
  const domain = 'demo--' + id + '.us-central1.hosted.app';
  const storageRules = readFileSync('storage.rules', 'utf8');
  const bucketMetadata = {
    name: bucket,
    projectNumber: '1234',
    location: 'EUROPE-WEST4',
    storageClass: 'STANDARD',
    iamConfiguration: {
      publicAccessPrevention: 'enforced',
      uniformBucketLevelAccess: { enabled: true },
    },
  };
  const responses: Record<string, unknown> = {
    ...defaults,
    'Authentication settings': {
      signIn: {
        email: { enabled: true, passwordRequired: false },
        allowDuplicateEmails: false,
      },
      authorizedDomains: [domain],
    },
    'Google provider': { enabled: true },
    'Private Storage bucket': bucketMetadata,
    'Storage rules release': { rulesetName: rulesName },
    'Storage ruleset': { source: { files: [{ content: storageRules }] } },
  };
  const read = (override: Record<string, unknown> = {}) =>
    jest.fn(async (url: string, label: string) => {
      if (label === 'Private Storage bucket')
        expect(new URL(url).pathname).toBe('/storage/v1/b/' + bucket);
      if (label === 'Storage rules release')
        expect(new URL(url).pathname).toBe(
          '/v1/' + resource + '/releases/firebase.storage/' + bucket,
        );
      expect(new URL(url).pathname).not.toMatch(
        /documents|accounts|users|\/o\//,
      );
      return { ...responses, ...override }[label];
    });
  const features = { origin: 'https://' + domain, storageRules };
  await expect(
    checkStaging(read(), local, undefined, features),
  ).resolves.toBeDefined();
  for (const override of [
    {
      'Authentication settings': {
        ...(responses['Authentication settings'] as object),
        authorizedDomains: [],
      },
    },
    { 'Google provider': { enabled: false } },
    { 'Private Storage bucket': { ...bucketMetadata, projectNumber: '999' } },
    {
      'Storage ruleset': {
        source: {
          files: [{ content: storageRules.replace('if false', 'if true') }],
        },
      },
    },
  ])
    await expect(
      checkStaging(read(override), local, undefined, features),
    ).rejects.toThrow(StagingError);
});
