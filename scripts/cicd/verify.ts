import { z } from 'zod';
import {
  demoProject,
  stagingImageBucket,
  stagingProject,
} from '../../src/lib/firebase/target';
import { canonicalRules } from '../staging/check';

export type DeployEnvironment = 'staging' | 'production';
export type MetadataRead = (url: string, label: string) => Promise<unknown>;

export class DeployVerifyError extends Error {}

export const ALLOWED_VERIFY_HOSTS = new Set([
  'firebase.googleapis.com',
  'firebaserules.googleapis.com',
  'firestore.googleapis.com',
  'storage.googleapis.com',
  'firebaseapphosting.googleapis.com',
]);

const SHA_REGEX = /^[0-9a-f]{40}$/;
const PROJECT_ID_REGEX = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const BACKEND_ID_REGEX = /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/;
const LOCATION_REGEX = /^[a-z]+-[a-z]+[0-9]+$/;

export interface VerifyOptions {
  environment: DeployEnvironment;
  projectId: string;
  commitSha: string;
  localFirestoreRules: string;
  localFirestoreIndexesJson: string;
  localStorageRules?: string;
  storageBucket?: string;
  appHosting?: {
    backendId: string;
    location: string;
  };
}

export interface SnapshotOptions {
  environment: DeployEnvironment;
  projectId: string;
  storageBucket?: string;
  appHosting?: {
    backendId: string;
    location: string;
  };
}

export interface ReleaseEvidence {
  environment: DeployEnvironment;
  projectId: string;
  projectNumber: string;
  commitSha: string;
  verifiedAt: string;
  firestoreRuleset: string;
  storageRuleset?: string;
  indexSummary: {
    declaredCount: number;
    remoteCount: number;
    readyCount: number;
    nonReadyCount: number;
  };
  appHosting?: {
    backendId: string;
    location: string;
    activeBuild: string;
    rolloutName: string;
    rolloutState: string;
    commitSha: string;
    autoRolloutBranch?: string;
    autoRolloutDisabled?: boolean;
  };
}

export interface PreDeploySnapshot {
  environment: DeployEnvironment;
  projectId: string;
  capturedAt: string;
  previousFirestoreRuleset: string | null;
  previousStorageRuleset: string | null;
  previousAppHosting: {
    backendId: string;
    location: string;
    activeBuild: string | null;
    commitSha: string | null;
    autoRolloutBranch?: string;
    autoRolloutDisabled?: boolean;
  } | null;
}

export function assertDeployTarget(
  environment: DeployEnvironment,
  projectId: string,
  backendId?: string,
) {
  if (!PROJECT_ID_REGEX.test(projectId))
    throw new DeployVerifyError('Invalid target Firebase project ID.');
  if (projectId === demoProject)
    throw new DeployVerifyError(
      'Demo emulator project cannot be used as a hosted deployment target.',
    );
  if (environment === 'staging') {
    if (projectId !== stagingProject)
      throw new DeployVerifyError(
        'Staging deployment must target ' + stagingProject + ' only.',
      );
    if (backendId !== undefined && backendId !== 'hea-staging')
      throw new DeployVerifyError(
        'Staging App Hosting deployment must target hea-staging only.',
      );
  }
  if (environment === 'production') {
    if (projectId === stagingProject)
      throw new DeployVerifyError(
        'Production deployment cannot target the Staging project.',
      );
    if (backendId !== undefined && backendId === 'hea-staging')
      throw new DeployVerifyError(
        'Production deployment cannot target the Staging App Hosting backend.',
      );
  }
}

export function assertCommitSha(sha: string) {
  if (!SHA_REGEX.test(sha))
    throw new DeployVerifyError(
      'Expected an exact 40-character lowercase Git commit SHA.',
    );
}

export function assertMetadataUrl(url: string, projectId: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:')
    throw new DeployVerifyError('Metadata requests must use HTTPS.');
  if (!ALLOWED_VERIFY_HOSTS.has(parsed.hostname))
    throw new DeployVerifyError(
      'Blocked unexpected metadata host: ' + parsed.hostname,
    );
  if (
    parsed.hostname !== 'storage.googleapis.com' &&
    !parsed.pathname.includes('/projects/' + projectId)
  )
    throw new DeployVerifyError(
      'Metadata request path is outside the target project.',
    );
  if (/\/(documents|accounts|users|o)\b/.test(parsed.pathname))
    throw new DeployVerifyError(
      'Data or user endpoints are forbidden in metadata verification.',
    );
}

async function readRulesetName(
  read: MetadataRead,
  projectId: string,
  releaseId: string,
  label: string,
): Promise<string> {
  const resource = 'projects/' + projectId;
  const release = await read(
    'https://firebaserules.googleapis.com/v1/' +
      resource +
      '/releases/' +
      releaseId,
    label + ' rules release',
  );
  const parsed = z.object({ rulesetName: z.string() }).safeParse(release);
  const prefix = resource + '/rulesets/';
  if (
    !parsed.success ||
    !parsed.data.rulesetName.startsWith(prefix) ||
    !/^[a-zA-Z0-9_-]+$/.test(parsed.data.rulesetName.slice(prefix.length))
  )
    throw new DeployVerifyError(
      'Unexpected ' + label + ' ruleset reference for ' + projectId + '.',
    );
  return parsed.data.rulesetName;
}

async function verifyRulesMatch(
  read: MetadataRead,
  projectId: string,
  releaseId: string,
  localRules: string,
  label: string,
): Promise<string> {
  const rulesetName = await readRulesetName(read, projectId, releaseId, label);
  const deployed = await read(
    'https://firebaserules.googleapis.com/v1/' + rulesetName,
    label + ' ruleset',
  );
  const files = z
    .object({
      source: z.object({
        files: z.tuple([z.object({ content: z.string() })]),
      }),
    })
    .safeParse(deployed);
  if (
    !files.success ||
    canonicalRules(files.data.source.files[0].content) !==
      canonicalRules(localRules)
  )
    throw new DeployVerifyError(
      'Published ' +
        label +
        ' rules do not match the checked-in source for ' +
        projectId +
        '.',
    );
  return rulesetName;
}

const localIndexesSchema = z.object({
  indexes: z
    .array(
      z.object({
        collectionGroup: z.string().min(1),
        queryScope: z.string().min(1),
        fields: z.array(z.record(z.string(), z.unknown())).min(1),
      }),
    )
    .default([]),
  fieldOverrides: z.array(z.record(z.string(), z.unknown())).default([]),
});

const remoteIndexSchema = z.object({
  name: z.string().min(1),
  queryScope: z.string().min(1).optional(),
  state: z.string().min(1),
  fields: z.array(z.record(z.string(), z.unknown())).default([]),
});

export async function verifyFirestoreIndexes(
  read: MetadataRead,
  projectId: string,
  localIndexesJson: string,
) {
  let rawLocal: unknown;
  try {
    rawLocal = JSON.parse(localIndexesJson);
  } catch {
    throw new DeployVerifyError('Checked-in firestore.indexes.json is invalid.');
  }
  const declared = localIndexesSchema.safeParse(rawLocal);
  if (!declared.success)
    throw new DeployVerifyError(
      'Checked-in firestore.indexes.json failed schema validation.',
    );

  const response = await read(
    'https://firestore.googleapis.com/v1/projects/' +
      projectId +
      '/databases/(default)/collectionGroups/-/indexes?pageSize=200',
    'Firestore indexes',
  );
  const remote = z
    .object({
      indexes: z.array(remoteIndexSchema).default([]),
      nextPageToken: z.string().optional(),
    })
    .safeParse(response);
  if (!remote.success || remote.data.nextPageToken)
    throw new DeployVerifyError(
      'Could not verify complete Firestore index list.',
    );

  const nonReady = remote.data.indexes.filter((idx) => idx.state !== 'READY');
  if (nonReady.length > 0)
    throw new DeployVerifyError(
      'Firestore indexes are not all READY (' +
        nonReady.map((i) => i.state).join(', ') +
        ').',
    );

  for (const expected of declared.data.indexes) {
    const found = remote.data.indexes.some(
      (idx) =>
        idx.name.includes('/collectionGroups/' + expected.collectionGroup + '/') &&
        idx.queryScope === expected.queryScope &&
        idx.state === 'READY',
    );
    if (!found)
      throw new DeployVerifyError(
        'Declared Firestore index for ' +
          expected.collectionGroup +
          ' is missing or not READY.',
      );
  }

  return {
    declaredCount: declared.data.indexes.length,
    remoteCount: remote.data.indexes.length,
    readyCount: remote.data.indexes.length,
    nonReadyCount: 0,
  };
}

export async function verifyAppHostingRollout(
  read: MetadataRead,
  projectId: string,
  location: string,
  backendId: string,
  expectedSha: string,
) {
  if (!LOCATION_REGEX.test(location) || !BACKEND_ID_REGEX.test(backendId))
    throw new DeployVerifyError('Invalid App Hosting location or backend ID.');
  assertCommitSha(expectedSha);

  const base =
    'https://firebaseapphosting.googleapis.com/v1beta/projects/' +
    projectId +
    '/locations/' +
    location +
    '/backends/' +
    backendId;
  const expectedBackendName =
    'projects/' +
    projectId +
    '/locations/' +
    location +
    '/backends/' +
    backendId;

  const backend = z
    .object({ name: z.literal(expectedBackendName) })
    .safeParse(await read(base, 'App Hosting backend'));
  if (!backend.success)
    throw new DeployVerifyError(
      'App Hosting backend ' + backendId + ' was not verified in ' + projectId + '.',
    );

  const traffic = z
    .object({
      current: z
        .object({
          splits: z
            .array(
              z.object({
                build: z.string().min(1),
                percent: z.number(),
              }),
            )
            .default([]),
        })
        .optional(),
      rolloutPolicy: z
        .object({
          codebaseBranch: z.string().optional(),
          disabled: z.boolean().optional(),
        })
        .optional(),
    })
    .safeParse(await read(base + '/traffic', 'App Hosting traffic'));
  if (!traffic.success)
    throw new DeployVerifyError(
      'Could not read App Hosting traffic configuration.',
    );

  const activeSplit = traffic.data.current?.splits.find(
    (split) => split.percent > 0,
  );
  const buildPrefix = expectedBackendName + '/builds/';
  if (
    !activeSplit ||
    !activeSplit.build.startsWith(buildPrefix) ||
    !/^[a-zA-Z0-9_-]+$/.test(activeSplit.build.slice(buildPrefix.length))
  )
    throw new DeployVerifyError(
      'No active App Hosting build is serving traffic for ' + backendId + '.',
    );

  const build = z
    .object({
      name: z.literal(activeSplit.build),
      state: z.literal('READY'),
      source: z.object({
        codebase: z.object({
          commit: z.string().optional(),
          revision: z.string().optional(),
        }),
      }),
    })
    .safeParse(
      await read(
        'https://firebaseapphosting.googleapis.com/v1beta/' + activeSplit.build,
        'App Hosting active build',
      ),
    );
  if (!build.success)
    throw new DeployVerifyError(
      'Active App Hosting build is not READY or missing codebase metadata.',
    );

  const deployedCommit =
    build.data.source.codebase.commit || build.data.source.codebase.revision;
  if (deployedCommit !== expectedSha)
    throw new DeployVerifyError(
      'App Hosting active build commit (' +
        (deployedCommit || 'unknown') +
        ') does not match expected revision ' +
        expectedSha +
        '.',
    );

  const rollouts = z
    .object({
      rollouts: z
        .array(
          z.object({
            name: z.string().min(1),
            state: z.string().min(1),
            build: z.string().min(1),
          }),
        )
        .default([]),
    })
    .safeParse(
      await read(base + '/rollouts?pageSize=20', 'App Hosting rollouts'),
    );
  if (!rollouts.success)
    throw new DeployVerifyError('Could not read App Hosting rollouts.');

  const matchingRollout = rollouts.data.rollouts.find(
    (r) => r.build === activeSplit.build && r.state === 'SUCCEEDED',
  );
  if (!matchingRollout)
    throw new DeployVerifyError(
      'No SUCCEEDED App Hosting rollout found for active build ' +
        activeSplit.build +
        '.',
    );

  return {
    backendId,
    location,
    activeBuild: activeSplit.build,
    rolloutName: matchingRollout.name,
    rolloutState: matchingRollout.state,
    commitSha: expectedSha,
    autoRolloutBranch: traffic.data.rolloutPolicy?.codebaseBranch,
    autoRolloutDisabled: traffic.data.rolloutPolicy?.disabled,
  };
}

export async function verifyDeployment(
  read: MetadataRead,
  options: VerifyOptions,
): Promise<ReleaseEvidence> {
  assertDeployTarget(
    options.environment,
    options.projectId,
    options.appHosting?.backendId,
  );
  assertCommitSha(options.commitSha);

  const checkedRead: MetadataRead = async (url, label) => {
    assertMetadataUrl(url, options.projectId);
    return read(url, label);
  };

  const resource = 'projects/' + options.projectId;
  const project = z
    .object({
      projectId: z.literal(options.projectId),
      state: z.literal('ACTIVE'),
      projectNumber: z.string().regex(/^\d+$/),
    })
    .safeParse(
      await checkedRead(
        'https://firebase.googleapis.com/v1beta1/' + resource,
        'Firebase project',
      ),
    );
  if (!project.success)
    throw new DeployVerifyError(
      'Active Firebase project mismatch for ' + options.projectId + '.',
    );

  const dbName = resource + '/databases/(default)';
  const database = z
    .object({
      name: z.literal(dbName),
      type: z.literal('FIRESTORE_NATIVE'),
    })
    .safeParse(
      await checkedRead(
        'https://firestore.googleapis.com/v1/' + dbName,
        'Default Firestore database',
      ),
    );
  if (!database.success)
    throw new DeployVerifyError(
      'Expected (default) FIRESTORE_NATIVE database on ' +
        options.projectId +
        '.',
    );

  const firestoreRuleset = await verifyRulesMatch(
    checkedRead,
    options.projectId,
    'cloud.firestore',
    options.localFirestoreRules,
    'Firestore',
  );

  const indexSummary = await verifyFirestoreIndexes(
    checkedRead,
    options.projectId,
    options.localFirestoreIndexesJson,
  );

  let storageRuleset: string | undefined;
  if (options.localStorageRules !== undefined) {
    const bucketName =
      options.storageBucket ||
      (options.environment === 'staging' ? stagingImageBucket : '');
    if (!bucketName)
      throw new DeployVerifyError(
        'Storage bucket name is required when verifying Storage rules.',
      );
    const bucket = z
      .object({
        name: z.literal(bucketName),
        projectNumber: z.literal(project.data.projectNumber),
        iamConfiguration: z.object({
          publicAccessPrevention: z.literal('enforced'),
          uniformBucketLevelAccess: z.object({ enabled: z.literal(true) }),
        }),
      })
      .safeParse(
        await checkedRead(
          'https://storage.googleapis.com/storage/v1/b/' +
            encodeURIComponent(bucketName) +
            '?fields=name,projectNumber,iamConfiguration(publicAccessPrevention,uniformBucketLevelAccess(enabled))',
          'Private Storage bucket',
        ),
      );
    if (!bucket.success)
      throw new DeployVerifyError(
        'Storage bucket metadata or access controls failed verification.',
      );
    storageRuleset = await verifyRulesMatch(
      checkedRead,
      options.projectId,
      'firebase.storage/' + bucketName,
      options.localStorageRules,
      'Storage',
    );
  }

  let appHostingEvidence: ReleaseEvidence['appHosting'];
  if (options.appHosting) {
    appHostingEvidence = await verifyAppHostingRollout(
      checkedRead,
      options.projectId,
      options.appHosting.location,
      options.appHosting.backendId,
      options.commitSha,
    );
  }

  return {
    environment: options.environment,
    projectId: options.projectId,
    projectNumber: project.data.projectNumber,
    commitSha: options.commitSha,
    verifiedAt: new Date().toISOString(),
    firestoreRuleset,
    ...(storageRuleset ? { storageRuleset } : {}),
    indexSummary,
    ...(appHostingEvidence ? { appHosting: appHostingEvidence } : {}),
  };
}

export async function snapshotDeployment(
  read: MetadataRead,
  options: SnapshotOptions,
): Promise<PreDeploySnapshot> {
  assertDeployTarget(
    options.environment,
    options.projectId,
    options.appHosting?.backendId,
  );
  const checkedRead: MetadataRead = async (url, label) => {
    assertMetadataUrl(url, options.projectId);
    return read(url, label);
  };

  let previousFirestoreRuleset: string | null = null;
  try {
    previousFirestoreRuleset = await readRulesetName(
      checkedRead,
      options.projectId,
      'cloud.firestore',
      'Firestore',
    );
  } catch {
    previousFirestoreRuleset = null;
  }

  let previousStorageRuleset: string | null = null;
  if (options.storageBucket) {
    try {
      previousStorageRuleset = await readRulesetName(
        checkedRead,
        options.projectId,
        'firebase.storage/' + options.storageBucket,
        'Storage',
      );
    } catch {
      previousStorageRuleset = null;
    }
  }

  let previousAppHosting: PreDeploySnapshot['previousAppHosting'] = null;
  if (options.appHosting) {
    const { backendId, location } = options.appHosting;
    if (!LOCATION_REGEX.test(location) || !BACKEND_ID_REGEX.test(backendId))
      throw new DeployVerifyError('Invalid App Hosting location or backend ID.');
    const base =
      'https://firebaseapphosting.googleapis.com/v1beta/projects/' +
      options.projectId +
      '/locations/' +
      location +
      '/backends/' +
      backendId;
    try {
      const traffic = z
        .object({
          current: z
            .object({
              splits: z
                .array(
                  z.object({
                    build: z.string().min(1),
                    percent: z.number(),
                  }),
                )
                .default([]),
            })
            .optional(),
          rolloutPolicy: z
            .object({
              codebaseBranch: z.string().optional(),
              disabled: z.boolean().optional(),
            })
            .optional(),
        })
        .safeParse(await checkedRead(base + '/traffic', 'App Hosting traffic'));
      const activeBuild =
        traffic.success
          ? (traffic.data.current?.splits.find((s) => s.percent > 0)?.build ??
            null)
          : null;
      let commitSha: string | null = null;
      if (
        activeBuild &&
        activeBuild.startsWith(
          'projects/' +
            options.projectId +
            '/locations/' +
            location +
            '/backends/' +
            backendId +
            '/builds/',
        )
      ) {
        const build = z
          .object({
            source: z
              .object({
                codebase: z
                  .object({
                    commit: z.string().optional(),
                    revision: z.string().optional(),
                  })
                  .optional(),
              })
              .optional(),
          })
          .safeParse(
            await checkedRead(
              'https://firebaseapphosting.googleapis.com/v1beta/' + activeBuild,
              'App Hosting previous build',
            ),
          );
        if (build.success) {
          commitSha =
            build.data.source?.codebase?.commit ??
            build.data.source?.codebase?.revision ??
            null;
        }
      }
      previousAppHosting = {
        backendId,
        location,
        activeBuild,
        commitSha,
        autoRolloutBranch: traffic.success
          ? traffic.data.rolloutPolicy?.codebaseBranch
          : undefined,
        autoRolloutDisabled: traffic.success
          ? traffic.data.rolloutPolicy?.disabled
          : undefined,
      };
    } catch {
      previousAppHosting = {
        backendId,
        location,
        activeBuild: null,
        commitSha: null,
      };
    }
  }

  return {
    environment: options.environment,
    projectId: options.projectId,
    capturedAt: new Date().toISOString(),
    previousFirestoreRuleset,
    previousStorageRuleset,
    previousAppHosting,
  };
}
