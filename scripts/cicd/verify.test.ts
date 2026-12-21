import { readFileSync } from 'node:fs';
import {
  assertCommitSha,
  assertDeployTarget,
  assertMetadataUrl,
  DeployVerifyError,
  snapshotDeployment,
  verifyDeployment,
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
const buildName = backendPath + '/builds/build-2026-12-21-001';
const rolloutName = backendPath + '/rollouts/build-2026-12-21-001';
const rulesetName = resource + '/rulesets/rs-staging-1';
const storageRulesetName = resource + '/rulesets/rs-storage-1';

const baseResponses: Record<string, unknown> = {
  'Firebase project': {
    projectId: stagingProject,
    projectNumber: '123456',
    state: 'ACTIVE',
  },
  'Default Firestore database': {
    name: resource + '/databases/(default)',
    type: 'FIRESTORE_NATIVE',
  },
  'Firestore rules release': { rulesetName },
  'Firestore ruleset': { source: { files: [{ content: localRules }] } },
  'Firestore indexes': { indexes: [] },
  'Private Storage bucket': {
    name: stagingImageBucket,
    projectNumber: '123456',
    iamConfiguration: {
      publicAccessPrevention: 'enforced',
      uniformBucketLevelAccess: { enabled: true },
    },
  },
  'Storage rules release': { rulesetName: storageRulesetName },
  'Storage ruleset': { source: { files: [{ content: localStorageRules }] } },
  'App Hosting backend': { name: backendPath },
  'App Hosting traffic': {
    current: { splits: [{ build: buildName, percent: 100 }] },
    rolloutPolicy: { codebaseBranch: 'master', disabled: true },
  },
  'App Hosting active build': {
    name: buildName,
    state: 'READY',
    source: { codebase: { commit: SHA } },
  },
  'App Hosting previous build': {
    source: { codebase: { commit: OTHER_SHA } },
  },
  'App Hosting rollouts': {
    rollouts: [{ name: rolloutName, state: 'SUCCEEDED', build: buildName }],
  },
};

function mockRead(overrides: Record<string, unknown> = {}) {
  const map = { ...baseResponses, ...overrides };
  return jest.fn(async (_url: string, label: string) => map[label]);
}

test('assertDeployTarget enforces strict Staging and Production isolation', () => {
  expect(() =>
    assertDeployTarget('staging', stagingProject, 'hea-staging'),
  ).not.toThrow();
  expect(() =>
    assertDeployTarget('production', 'hea-dogs-hotel', 'hea-prod'),
  ).not.toThrow();

  expect(() =>
    assertDeployTarget('staging', 'hea-dogs-hotel', 'hea-staging'),
  ).toThrow(DeployVerifyError);
  expect(() =>
    assertDeployTarget('staging', stagingProject, 'hea-prod'),
  ).toThrow(DeployVerifyError);
  expect(() =>
    assertDeployTarget('production', stagingProject, 'hea-prod'),
  ).toThrow(DeployVerifyError);
  expect(() =>
    assertDeployTarget('production', 'hea-dogs-hotel', 'hea-staging'),
  ).toThrow(DeployVerifyError);
  expect(() => assertDeployTarget('staging', demoProject)).toThrow(
    DeployVerifyError,
  );
  expect(() => assertDeployTarget('production', demoProject)).toThrow(
    DeployVerifyError,
  );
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
      'https://firebase.googleapis.com/v1beta1/projects/' + stagingProject,
      stagingProject,
    ),
  ).not.toThrow();
  for (const bad of [
    'http://firebase.googleapis.com/v1beta1/projects/' + stagingProject,
    'https://example.test/projects/' + stagingProject,
    'https://firebase.googleapis.com/v1beta1/projects/other-project',
    'https://firestore.googleapis.com/v1/projects/' +
      stagingProject +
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

test('verifyDeployment verifies Staging rules, indexes, optional Storage and App Hosting rollout', async () => {
  const read = mockRead();
  const evidence = await verifyDeployment(read, {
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
  expect(evidence.indexSummary).toEqual({
    declaredCount: 0,
    remoteCount: 0,
    readyCount: 0,
    nonReadyCount: 0,
  });
  expect(evidence.appHosting).toMatchObject({
    backendId: 'hea-staging',
    activeBuild: buildName,
    rolloutName,
    rolloutState: 'SUCCEEDED',
    commitSha: SHA,
    autoRolloutDisabled: true,
  });
});

test('verifyDeployment rejects rules drift, non-READY indexes and mismatched rollout SHAs', async () => {
  const baseOpts = {
    environment: 'staging' as const,
    projectId: stagingProject,
    commitSha: SHA,
    localFirestoreRules: localRules,
    localFirestoreIndexesJson: localIndexes,
    appHosting: { backendId: 'hea-staging', location: 'us-central1' },
  };

  await expect(
    verifyDeployment(
      mockRead({
        'Firestore ruleset': {
          source: {
            files: [{ content: localRules.replace('if false', 'if true') }],
          },
        },
      }),
      baseOpts,
    ),
  ).rejects.toThrow(DeployVerifyError);

  await expect(
    verifyDeployment(
      mockRead({
        'Firestore indexes': {
          indexes: [
            {
              name: resource + '/databases/(default)/collectionGroups/invitations/indexes/1',
              queryScope: 'COLLECTION',
              state: 'CREATING',
              fields: [],
            },
          ],
        },
      }),
      baseOpts,
    ),
  ).rejects.toThrow(DeployVerifyError);

  await expect(
    verifyDeployment(
      mockRead({
        'App Hosting active build': {
          name: buildName,
          state: 'READY',
          source: { codebase: { commit: OTHER_SHA } },
        },
      }),
      baseOpts,
    ),
  ).rejects.toThrow(DeployVerifyError);

  await expect(
    verifyDeployment(
      mockRead({
        'App Hosting rollouts': {
          rollouts: [{ name: rolloutName, state: 'FAILED', build: buildName }],
        },
      }),
      baseOpts,
    ),
  ).rejects.toThrow(DeployVerifyError);
});

test('snapshotDeployment captures previous rulesets and active App Hosting commit for rollback', async () => {
  const snapshot = await snapshotDeployment(mockRead(), {
    environment: 'staging',
    projectId: stagingProject,
    storageBucket: stagingImageBucket,
    appHosting: { backendId: 'hea-staging', location: 'us-central1' },
  });

  expect(snapshot.previousFirestoreRuleset).toBe(rulesetName);
  expect(snapshot.previousStorageRuleset).toBe(storageRulesetName);
  expect(snapshot.previousAppHosting).toMatchObject({
    backendId: 'hea-staging',
    activeBuild: buildName,
    commitSha: OTHER_SHA,
  });
});
