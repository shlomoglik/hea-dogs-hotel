import { readFileSync } from 'node:fs';
import {
  assertCommitSha,
  assertDeployTarget,
  assertMetadataUrl,
  DeployVerifyError,
  preflightDeployment,
  verifyDeployment,
  verifyFirestoreIndexes,
} from './verify';
import {
  demoProject,
  stagingImageBucket,
  stagingProject,
} from '../../src/lib/firebase/target';

const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const localRules = readFileSync('firestore.rules', 'utf8');
const localIndexes = readFileSync('firestore.indexes.json', 'utf8');
const localStorageRules = readFileSync('storage.rules', 'utf8');
const resource = 'projects/' + stagingProject;
const backendPath =
  resource + '/locations/us-central1/backends/hea-staging';
const repoLinkPath =
  resource +
  '/locations/us-central1/connections/apphosting-github-conn/gitRepositoryLinks/shlomoglik-hea-dogs-hotel';
const buildName =
  'projects/123456789012/locations/us-central1/backends/hea-staging/builds/build-2026-12-21-001';
const rolloutName =
  'projects/123456789012/locations/us-central1/backends/hea-staging/rollouts/build-2026-12-21-001';
const rulesetName = resource + '/rulesets/rs-staging-1';
const storageRulesetName = resource + '/rulesets/rs-storage-1';

// Realistic official Firebase / Google Cloud REST API fixtures
const baseResponses: Record<string, unknown> = {
  'Firebase project': {
    name: resource,
    projectId: stagingProject,
    projectNumber: '123456789012',
    displayName: 'HEA Dogs Hotel Staging',
    state: 'ACTIVE',
  },
  'Default Firestore database': {
    name: resource + '/databases/(default)',
    uid: 'db-uid-1',
    locationId: 'eur3',
    type: 'FIRESTORE_NATIVE',
    concurrencyMode: 'OPTIMISTIC',
  },
  'Firestore rules release': {
    name: resource + '/releases/cloud.firestore',
    rulesetName,
    createTime: '2026-12-21T18:00:00Z',
    updateTime: '2026-12-21T18:00:00Z',
  },
  'Firestore ruleset': {
    name: rulesetName,
    source: { files: [{ name: 'firestore.rules', content: localRules }] },
  },
  'Firestore indexes': { indexes: [] },
  'Firestore field overrides': {
    fields: [
      {
        name:
          resource +
          '/databases/(default)/collectionGroups/invitations/fields/status',
        indexConfig: {
          usesAncestorConfig: false,
          indexes: [
            { queryScope: 'COLLECTION', order: 'ASCENDING' },
            { queryScope: 'COLLECTION', order: 'DESCENDING' },
            { queryScope: 'COLLECTION', arrayConfig: 'CONTAINS' },
            { queryScope: 'COLLECTION_GROUP', order: 'ASCENDING' },
          ].map(({ queryScope, ...mode }) => ({
            queryScope,
            state: 'READY',
            fields: [{ fieldPath: 'status', ...mode }],
          })),
        },
      },
    ],
  },
  'Private Storage bucket': {
    name: stagingImageBucket,
    projectNumber: '123456789012',
    iamConfiguration: {
      publicAccessPrevention: 'enforced',
      uniformBucketLevelAccess: { enabled: true },
    },
  },
  'Storage rules release': {
    name: resource + '/releases/firebase.storage/' + stagingImageBucket,
    rulesetName: storageRulesetName,
  },
  'Storage ruleset': {
    name: storageRulesetName,
    source: { files: [{ name: 'storage.rules', content: localStorageRules }] },
  },
  'App Hosting backend': {
    name: backendPath,
    environment: 'staging',
    servingLocality: 'REGIONAL_STRICT',
    codebase: {
      repository: repoLinkPath,
      rootDirectory: '/',
    },
    uri: 'hea-staging--hea-dogs-hotel-staging.us-central1.hosted.app',
  },
  'Developer Connect repository link': {
    name: repoLinkPath,
    cloneUri: 'https://github.com/shlomoglik/hea-dogs-hotel.git',
  },
  'App Hosting traffic': {
    name: backendPath + '/traffic',
    current: { splits: [{ build: buildName, percent: 100 }] },
    rolloutPolicy: {
      codebaseBranch: 'master',
      disabled: true,
      disabledTime: '2026-12-21T18:00:00Z',
    },
  },
  'App Hosting active build': {
    name: buildName,
    state: 'READY',
    source: {
      codebase: {
        branch: 'master',
        hash: SHA,
        commitMessage: 'feat: verified release',
      },
    },
  },
  'App Hosting previous build': {
    name: buildName,
    state: 'READY',
    source: {
      codebase: {
        branch: 'master',
        hash: OTHER_SHA,
      },
    },
  },
  'App Hosting rollouts': {
    rollouts: [
      {
        name: rolloutName,
        state: 'SUCCEEDED',
        build: buildName,
        createTime: '2026-12-21T18:01:00Z',
      },
    ],
  },
};

function mockRead(overrides: Record<string, unknown> = {}) {
  const map = { ...baseResponses, ...overrides };
  return jest.fn(async (_url: string, label: string) => map[label]);
}

const noWait = async () => {};

test('assertDeployTarget enforces strict Staging and Production isolation', () => {
  expect(() =>
    assertDeployTarget('staging', stagingProject, 'hea-staging'),
  ).not.toThrow();
  expect(() =>
    assertDeployTarget('production', 'hea-dogs-hotel', 'hea-prod'),
  ).not.toThrow();

  for (const [env, project, backend] of [
    ['staging', 'hea-dogs-hotel', 'hea-staging'],
    ['staging', stagingProject, 'hea-prod'],
    ['production', stagingProject, 'hea-prod'],
    ['production', 'hea-dogs-hotel', 'hea-staging'],
    ['staging', demoProject, undefined],
    ['production', demoProject, undefined],
  ] as const) {
    expect(() => assertDeployTarget(env, project, backend)).toThrow(
      DeployVerifyError,
    );
  }
});

test('assertCommitSha requires an exact 40-char lowercase SHA', () => {
  expect(() => assertCommitSha(SHA)).not.toThrow();
  for (const bad of ['master', 'HEAD', 'a'.repeat(7), 'A'.repeat(40), '']) {
    expect(() => assertCommitSha(bad)).toThrow(DeployVerifyError);
  }
});

test('assertMetadataUrl blocks non-HTTPS, unknown hosts, cross-project and data paths', () => {
  expect(() =>
    assertMetadataUrl(
      'https://developerconnect.googleapis.com/v1/' + repoLinkPath,
      stagingProject,
    ),
  ).not.toThrow();
  for (const bad of [
    'http://firebase.googleapis.com/v1beta1/' + resource,
    'https://example.test/' + resource,
    'https://firebase.googleapis.com/v1beta1/projects/other-project',
    'https://firestore.googleapis.com/v1/' +
      resource +
      '/databases/(default)/documents/invitations',
    'https://storage.googleapis.com/storage/v1/b/' +
      stagingImageBucket +
      '/o/private.jpg',
  ]) {
    expect(() => assertMetadataUrl(bad, stagingProject)).toThrow(
      DeployVerifyError,
    );
  }
});

test('verifyDeployment verifies rules, indexes, Storage and App Hosting source.codebase.hash at 100% traffic', async () => {
  const evidence = await verifyDeployment(mockRead(), {
    environment: 'staging',
    projectId: stagingProject,
    commitSha: SHA,
    localFirestoreRules: localRules,
    localFirestoreIndexesJson: localIndexes,
    localStorageRules,
    storageBucket: stagingImageBucket,
    appHosting: { backendId: 'hea-staging', location: 'us-central1' },
  });

  expect(evidence.projectId).toBe(stagingProject);
  expect(evidence.commitSha).toBe(SHA);
  expect(evidence.firestoreRuleset).toBe(rulesetName);
  expect(evidence.storageRuleset).toBe(storageRulesetName);
  expect(evidence.appHosting).toMatchObject({
    backendId: 'hea-staging',
    environment: 'staging',
    repositoryUri: 'https://github.com/shlomoglik/hea-dogs-hotel.git',
    activeBuild: buildName,
    rolloutName,
    rolloutState: 'SUCCEEDED',
    commitHash: SHA,
    trafficPercent: 100,
    autoRolloutDisabled: true,
  });
});

// App Hosting returns project-number build refs in traffic and project-ID refs
// in rollout listings. These are aliases only within the verified project.
const aliasedBuild = buildName.replace('123456789012', stagingProject);
const aliasedRollout = rolloutName.replace('123456789012', stagingProject);
const rolloutVerifyOptions = {
  environment: 'staging' as const,
  projectId: stagingProject,
  commitSha: SHA,
  localFirestoreRules: localRules,
  localFirestoreIndexesJson: localIndexes,
  appHosting: { backendId: 'hea-staging', location: 'us-central1' },
};

test('verifyDeployment accepts the same build by verified project ID and number', async () => {
  const evidence = await verifyDeployment(
    mockRead({
      'App Hosting rollouts': {
        rollouts: [
          { name: aliasedRollout, state: 'SUCCEEDED', build: aliasedBuild },
        ],
      },
    }),
    rolloutVerifyOptions,
  );
  expect(evidence.appHosting).toMatchObject({
    activeBuild: buildName,
    rolloutName: aliasedRollout,
    rolloutState: 'SUCCEEDED',
    commitHash: SHA,
    trafficPercent: 100,
  });
});

test.each([
  aliasedBuild.replace(stagingProject, 'another-project'),
  aliasedBuild.replace('us-central1', 'europe-west4'),
  aliasedBuild.replace('hea-staging', 'other-backend'),
  aliasedBuild.replace('build-2026-12-21-001', 'build-other'),
])('verifyDeployment rejects non-identical build ref %s', async (otherBuild) => {
  await expect(
    verifyDeployment(
      mockRead({
        'App Hosting rollouts': {
          rollouts: [
            { name: aliasedRollout, state: 'SUCCEEDED', build: otherBuild },
          ],
        },
      }),
      rolloutVerifyOptions,
    ),
  ).rejects.toThrow(/No SUCCEEDED App Hosting rollout/);
});

test.each(['FAILED', 'CANCELLED'])('verifyDeployment rejects aliased %s rollout', async (state) => {
  await expect(
    verifyDeployment(
      mockRead({
        'App Hosting rollouts': {
          rollouts: [{ name: aliasedRollout, state, build: aliasedBuild }],
        },
      }),
      rolloutVerifyOptions,
    ),
  ).rejects.toThrow('ended with state ' + state);
});

test('verifyDeployment reads later rollout pages without assuming list order', async () => {
  const read = jest.fn(async (url: string, label: string) => {
    if (label !== 'App Hosting rollouts') return baseResponses[label];
    if (url.includes('pageToken=next%2Bpage')) {
      return {
        rollouts: [
          { name: aliasedRollout, state: 'SUCCEEDED', build: aliasedBuild },
        ],
      };
    }
    return { rollouts: [], nextPageToken: 'next+page' };
  });
  const result = await verifyDeployment(read, rolloutVerifyOptions);
  expect(result.appHosting?.rolloutName).toBe(aliasedRollout);
  expect(
    read.mock.calls.filter(([, label]) => label === 'App Hosting rollouts'),
  ).toHaveLength(2);
});

test('verifyDeployment does not ignore a matching failed rollout on a later page', async () => {
  const read = jest.fn(async (url: string, label: string) => {
    if (label !== 'App Hosting rollouts') return baseResponses[label];
    if (url.includes('pageToken=next')) {
      return {
        rollouts: [
          { name: aliasedRollout + '-failed', state: 'FAILED', build: aliasedBuild },
        ],
      };
    }
    return {
      rollouts: [{ name: rolloutName, state: 'SUCCEEDED', build: buildName }],
      nextPageToken: 'next',
    };
  });
  await expect(verifyDeployment(read, rolloutVerifyOptions)).rejects.toThrow(
    'ended with state FAILED',
  );
});

test('verifyDeployment rejects build missing source.codebase.hash or partial traffic split', async () => {
  const opts = {
    environment: 'staging' as const,
    projectId: stagingProject,
    commitSha: SHA,
    localFirestoreRules: localRules,
    localFirestoreIndexesJson: localIndexes,
    appHosting: { backendId: 'hea-staging', location: 'us-central1' },
  };

  // Input-only commit without output-only resolved hash must be rejected
  await expect(
    verifyDeployment(
      mockRead({
        'App Hosting active build': {
          name: buildName,
          state: 'READY',
          source: { codebase: { commit: SHA } },
        },
      }),
      opts,
    ),
  ).rejects.toThrow(DeployVerifyError);

  // Partial traffic split (< 100%) must be rejected
  await expect(
    verifyDeployment(
      mockRead({
        'App Hosting traffic': {
          name: backendPath + '/traffic',
          current: {
            splits: [
              { build: buildName, percent: 50 },
              { build: backendPath + '/builds/build-old', percent: 50 },
            ],
          },
          rolloutPolicy: { codebaseBranch: 'master', disabled: true },
        },
      }),
      opts,
    ),
  ).rejects.toThrow(DeployVerifyError);
});

test('verifyDeployment polls asynchronously until App Hosting rollout transitions PROGRESSING -> SUCCEEDED', async () => {
  let rolloutCalls = 0;
  const read = jest.fn(async (_url: string, label: string) => {
    if (label === 'App Hosting rollouts') {
      rolloutCalls++;
      return {
        rollouts: [
          {
            name: rolloutName,
            state: rolloutCalls === 1 ? 'PROGRESSING' : 'SUCCEEDED',
            build: buildName,
          },
        ],
      };
    }
    return baseResponses[label];
  });

  const evidence = await verifyDeployment(read, {
    environment: 'staging',
    projectId: stagingProject,
    commitSha: SHA,
    localFirestoreRules: localRules,
    localFirestoreIndexesJson: localIndexes,
    appHosting: { backendId: 'hea-staging', location: 'us-central1' },
    poll: { timeoutMs: 5000, intervalMs: 1, sleep: noWait },
  });

  expect(rolloutCalls).toBe(2);
  expect(evidence.appHosting?.rolloutState).toBe('SUCCEEDED');
});

test('preflightDeployment fails closed when independent auto-rollouts are enabled, env/repo mismatch, or metadata missing', async () => {
  const opts = {
    environment: 'staging' as const,
    projectId: stagingProject,
    storageBucket: stagingImageBucket,
    appHosting: { backendId: 'hea-staging', location: 'us-central1' },
  };

  // Passing preflight captures required prior rulesets & active commitHash
  const snap = await preflightDeployment(mockRead(), opts);
  expect(snap.previousFirestoreRuleset).toBe(rulesetName);
  expect(snap.previousStorageRuleset).toBe(storageRulesetName);
  expect(snap.previousAppHosting).toMatchObject({
    environment: 'staging',
    activeBuild: buildName,
    commitHash: OTHER_SHA,
    autoRolloutDisabled: true,
  });

  // Independent automatic rollouts enabled -> fail closed
  await expect(
    preflightDeployment(
      mockRead({
        'App Hosting traffic': {
          name: backendPath + '/traffic',
          current: { splits: [{ build: buildName, percent: 100 }] },
          rolloutPolicy: { codebaseBranch: 'master', disabled: false },
        },
      }),
      opts,
    ),
  ).rejects.toThrow(/automatic rollouts/i);

  // Wrong backend environment -> fail closed
  await expect(
    preflightDeployment(
      mockRead({
        'App Hosting backend': {
          ...(baseResponses['App Hosting backend'] as object),
          environment: 'production',
        },
      }),
      opts,
    ),
  ).rejects.toThrow(DeployVerifyError);

  // Wrong connected GitHub repository -> fail closed
  await expect(
    preflightDeployment(
      mockRead({
        'Developer Connect repository link': {
          name: repoLinkPath,
          cloneUri: 'https://github.com/other/repo.git',
        },
      }),
      opts,
    ),
  ).rejects.toThrow(DeployVerifyError);

  // Missing required prior Firestore ruleset -> fail closed (never swallow!)
  await expect(
    preflightDeployment(
      mockRead({ 'Firestore rules release': {} }),
      opts,
    ),
  ).rejects.toThrow(DeployVerifyError);
});

test('verifyFirestoreIndexes normalizes __name__, checks ordering, paginates, verifies fieldOverrides and polls CREATING -> READY', async () => {
  const declared = JSON.stringify({
    indexes: [
      {
        collectionGroup: 'invitations',
        queryScope: 'COLLECTION',
        fields: [
          { fieldPath: 'status', order: 'ASCENDING' },
          { fieldPath: 'startDate', order: 'DESCENDING' },
        ],
      },
    ],
    fieldOverrides: [
      {
        collectionGroup: 'invitations',
        fieldPath: 'expiresAt',
        ttl: true,
        indexes: [{ order: 'ASCENDING', queryScope: 'COLLECTION' }],
      },
    ],
  });

  let indexAttempt = 0;
  const paginatedRead = jest.fn(async (url: string, label: string) => {
    if (label === 'Firestore indexes') {
      if (url.includes('pageToken=page2')) {
        indexAttempt++;
        return {
          indexes: [
            {
              name:
                resource +
                '/databases/(default)/collectionGroups/invitations/indexes/idx2',
              queryScope: 'COLLECTION',
              apiScope: 'ANY_API',
              state: indexAttempt === 1 ? 'CREATING' : 'READY',
              fields: [
                { fieldPath: 'status', order: 'ASCENDING' },
                { fieldPath: 'startDate', order: 'DESCENDING' },
                { fieldPath: '__name__', order: 'DESCENDING' },
              ],
            },
          ],
        };
      }
      return {
        indexes: [
          {
            name:
              resource +
              '/databases/(default)/collectionGroups/dogs/indexes/idx1',
            queryScope: 'COLLECTION',
            state: 'READY',
            fields: [
              { fieldPath: 'ownerId', order: 'ASCENDING' },
              { fieldPath: '__name__', order: 'ASCENDING' },
            ],
          },
        ],
        nextPageToken: 'page2',
      };
    }
    if (label === 'Firestore field overrides') {
      return {
        fields: [
          {
            name:
              resource +
              '/databases/(default)/collectionGroups/invitations/fields/expiresAt',
            ttlConfig: { state: 'ACTIVE' },
            indexConfig: {
              usesAncestorConfig: false,
              indexes: [
                {
                  queryScope: 'COLLECTION',
                  state: 'READY',
                  fields: [{ fieldPath: 'expiresAt', order: 'ASCENDING' }],
                },
              ],
            },
          },
        ],
      };
    }
    return {};
  });

  const summary = await verifyFirestoreIndexes(
    paginatedRead,
    stagingProject,
    declared,
    { timeoutMs: 5000, intervalMs: 1, sleep: noWait },
  );
  expect(summary).toEqual({
    declaredCount: 1,
    remoteCount: 2,
    readyCount: 2,
    nonReadyCount: 0,
    declaredFieldOverridesCount: 1,
    remoteFieldOverridesCount: 1,
  });

  // Wrong field ordering (ASCENDING instead of DESCENDING) must be rejected
  const wrongOrderRead = jest.fn(async (_url: string, label: string) => {
    if (label === 'Firestore indexes') {
      return {
        indexes: [
          {
            name:
              resource +
              '/databases/(default)/collectionGroups/invitations/indexes/idx2',
            queryScope: 'COLLECTION',
            state: 'READY',
            fields: [
              { fieldPath: 'status', order: 'ASCENDING' },
              { fieldPath: 'startDate', order: 'ASCENDING' },
              { fieldPath: '__name__', order: 'ASCENDING' },
            ],
          },
        ],
      };
    }
    return { fields: [] };
  });
  await expect(
    verifyFirestoreIndexes(wrongOrderRead, stagingProject, declared),
  ).rejects.toThrow(DeployVerifyError);
});
