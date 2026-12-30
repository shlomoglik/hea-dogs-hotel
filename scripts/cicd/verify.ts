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

export const EXPECTED_REPO_CLONE_URI =
  /^https:\/\/github\.com\/shlomoglik\/hea-dogs-hotel(?:\.git)?$/;

export const ALLOWED_VERIFY_HOSTS = new Set([
  'firebase.googleapis.com',
  'firebaserules.googleapis.com',
  'firestore.googleapis.com',
  'storage.googleapis.com',
  'firebaseapphosting.googleapis.com',
  'developerconnect.googleapis.com',
]);

const SHA_REGEX = /^[0-9a-f]{40}$/;
const PROJECT_ID_REGEX = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const BACKEND_ID_REGEX = /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/;
const LOCATION_REGEX = /^[a-z]+-[a-z]+[0-9]+$/;
const MAX_PAGES = 25;

export interface PollOptions {
  timeoutMs?: number;
  intervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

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
  poll?: PollOptions;
}

export interface PreflightOptions {
  environment: DeployEnvironment;
  projectId: string;
  storageBucket?: string;
  appHosting?: {
    backendId: string;
    location: string;
  };
  allowAutoRolloutEnabled?: boolean;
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
    declaredFieldOverridesCount: number;
    remoteFieldOverridesCount: number;
  };
  appHosting?: {
    backendId: string;
    location: string;
    environment: string;
    repositoryUri: string;
    activeBuild: string;
    rolloutName: string;
    rolloutState: string;
    commitHash: string;
    trafficPercent: number;
    autoRolloutBranch?: string;
    autoRolloutDisabled: boolean;
  };
}

export interface PreDeploySnapshot {
  environment: DeployEnvironment;
  projectId: string;
  projectNumber: string;
  capturedAt: string;
  previousFirestoreRuleset: string;
  previousStorageRuleset: string | null;
  previousAppHosting: {
    backendId: string;
    location: string;
    environment: string;
    repositoryUri: string;
    activeBuild: string | null;
    commitHash: string | null;
    autoRolloutBranch?: string;
    autoRolloutDisabled: boolean;
  } | null;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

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

export function assertMetadataUrl(
  url: string,
  projectId: string,
  projectNumber?: string,
) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:')
    throw new DeployVerifyError('Metadata requests must use HTTPS.');
  if (!ALLOWED_VERIFY_HOSTS.has(parsed.hostname))
    throw new DeployVerifyError(
      'Blocked unexpected metadata host: ' + parsed.hostname,
    );
  const matchesProject =
    parsed.pathname.includes('/projects/' + projectId) ||
    Boolean(
      projectNumber && parsed.pathname.includes('/projects/' + projectNumber),
    );
  if (parsed.hostname !== 'storage.googleapis.com' && !matchesProject)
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

const indexFieldSchema = z.object({
  fieldPath: z.string().min(1),
  order: z.enum(['ASCENDING', 'DESCENDING']).optional(),
  arrayConfig: z.enum(['CONTAINS']).optional(),
  vectorConfig: z
    .object({
      dimension: z.number().int().positive(),
      flat: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
});

type IndexField = z.infer<typeof indexFieldSchema>;

const localIndexSchema = z.object({
  collectionGroup: z.string().min(1),
  queryScope: z.enum(['COLLECTION', 'COLLECTION_GROUP', 'COLLECTION_RECURSIVE']),
  apiScope: z.string().min(1).optional(),
  density: z.string().min(1).optional(),
  fields: z.array(indexFieldSchema).min(1),
});

const localFieldOverrideSchema = z.object({
  collectionGroup: z.string().min(1),
  fieldPath: z.string().min(1),
  ttl: z.boolean().optional(),
  indexes: z
    .array(
      z.object({
        order: z.enum(['ASCENDING', 'DESCENDING']).optional(),
        arrayConfig: z.enum(['CONTAINS']).optional(),
        queryScope: z
          .enum(['COLLECTION', 'COLLECTION_GROUP', 'COLLECTION_RECURSIVE'])
          .optional(),
      }),
    )
    .default([]),
});

const localIndexesFileSchema = z.object({
  indexes: z.array(localIndexSchema).default([]),
  fieldOverrides: z.array(localFieldOverrideSchema).default([]),
});

const remoteIndexSchema = z.object({
  name: z.string().min(1),
  queryScope: z.string().min(1),
  apiScope: z.string().min(1).optional(),
  density: z.string().min(1).optional(),
  state: z.string().min(1),
  fields: z.array(indexFieldSchema).default([]),
});

const remoteFieldSchema = z.object({
  name: z.string().min(1),
  indexConfig: z
    .object({
      usesAncestorConfig: z.boolean().optional(),
      indexes: z
        .array(
          z.object({
            queryScope: z.string().optional(),
            state: z.string().optional(),
            fields: z.array(indexFieldSchema).default([]),
          }),
        )
        .default([]),
    })
    .optional(),
  ttlConfig: z
    .object({
      state: z.string().optional(),
    })
    .optional(),
});

function normalizeFields(fields: IndexField[]): string {
  // Firestore implicitly appends __name__ (before any trailing vectorConfig)
  // on composite indexes. Strip implicit __name__ when normalizing for equality
  // unless it was explicitly ordered differently.
  const explicit = fields.filter((f) => f.fieldPath !== '__name__');
  return JSON.stringify(
    explicit.map((f) => ({
      fieldPath: f.fieldPath,
      ...(f.order ? { order: f.order } : {}),
      ...(f.arrayConfig ? { arrayConfig: f.arrayConfig } : {}),
      ...(f.vectorConfig
        ? { vectorConfig: { dimension: f.vectorConfig.dimension } }
        : {}),
    })),
  );
}

function parseCollectionGroup(resourceName: string): string {
  const match = resourceName.match(/\/collectionGroups\/([^/]+)\//);
  return match ? match[1] : '';
}

function parseFieldPath(resourceName: string): string {
  const match = resourceName.match(/\/fields\/(.+)$/);
  return match ? match[1] : '';
}

async function listAllPaginated<T>(
  read: MetadataRead,
  baseUrl: string,
  label: string,
  key: 'indexes' | 'fields' | 'rollouts',
  itemSchema: z.ZodType<T>,
): Promise<T[]> {
  const items: T[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    pages++;
    if (pages > MAX_PAGES)
      throw new DeployVerifyError(
        label + ' exceeded maximum pagination limit (' + MAX_PAGES + ').',
      );
    const sep = baseUrl.includes('?') ? '&' : '?';
    const url = pageToken
      ? baseUrl + sep + 'pageToken=' + encodeURIComponent(pageToken)
      : baseUrl;
    const raw = await read(url, label);
    const page = z
      .object({
        [key]: z.array(itemSchema).default([]),
        nextPageToken: z.string().optional(),
      })
      .safeParse(raw);
    if (!page.success)
      throw new DeployVerifyError('Unexpected ' + label + ' response schema.');
    items.push(...((page.data[key] as T[]) || []));
    pageToken =
      typeof page.data.nextPageToken === 'string'
        ? page.data.nextPageToken
        : undefined;
  } while (pageToken);
  return items;
}

export async function verifyFirestoreIndexes(
  read: MetadataRead,
  projectId: string,
  localIndexesJson: string,
  poll: PollOptions = {},
) {
  let rawLocal: unknown;
  try {
    rawLocal = JSON.parse(localIndexesJson);
  } catch {
    throw new DeployVerifyError('Checked-in firestore.indexes.json is invalid.');
  }
  const declared = localIndexesFileSchema.safeParse(rawLocal);
  if (!declared.success)
    throw new DeployVerifyError(
      'Checked-in firestore.indexes.json failed schema validation.',
    );

  const timeoutMs = poll.timeoutMs ?? 0;
  const intervalMs = poll.intervalMs ?? 5000;
  const sleep = poll.sleep ?? defaultSleep;
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const remoteIndexes = await listAllPaginated(
      read,
      'https://firestore.googleapis.com/v1/projects/' +
        projectId +
        '/databases/(default)/collectionGroups/-/indexes',
      'Firestore indexes',
      'indexes',
      remoteIndexSchema,
    );

    const remoteFields = (
      await listAllPaginated(
        read,
        'https://firestore.googleapis.com/v1/projects/' +
          projectId +
          '/databases/(default)/collectionGroups/-/fields?filter=' +
          encodeURIComponent(
            'indexConfig.usesAncestorConfig=false OR ttlConfig:*',
          ),
        'Firestore field overrides',
        'fields',
        remoteFieldSchema,
      )
    ).filter((f) => !f.name.includes('__default__'));

    const brokenIndex = remoteIndexes.find(
      (idx) => idx.state !== 'READY' && idx.state !== 'CREATING',
    );
    if (brokenIndex)
      throw new DeployVerifyError(
        'Firestore index ' +
          brokenIndex.name +
          ' is in terminal non-ready state: ' +
          brokenIndex.state +
          '.',
      );

    const creatingIndexes = remoteIndexes.filter(
      (idx) => idx.state === 'CREATING',
    );
    const creatingFieldIndex = remoteFields.some((f) =>
      (f.indexConfig?.indexes ?? []).some((i) => i.state === 'CREATING'),
    );
    const creatingTtl = remoteFields.some(
      (f) => f.ttlConfig?.state === 'CREATING',
    );

    if (creatingIndexes.length > 0 || creatingFieldIndex || creatingTtl) {
      if (Date.now() >= deadline) {
        throw new DeployVerifyError(
          'Firestore indexes or field overrides are still CREATING after timeout.',
        );
      }
      await sleep(intervalMs);
      continue;
    }

    for (const expected of declared.data.indexes) {
      const expectedFields = normalizeFields(expected.fields);
      const expectedApiScope = expected.apiScope ?? 'ANY_API';
      const found = remoteIndexes.some((remote) => {
        const cg = parseCollectionGroup(remote.name);
        const remoteApiScope = remote.apiScope ?? 'ANY_API';
        return (
          cg === expected.collectionGroup &&
          remote.queryScope === expected.queryScope &&
          remoteApiScope === expectedApiScope &&
          remote.state === 'READY' &&
          normalizeFields(remote.fields) === expectedFields
        );
      });
      if (!found)
        throw new DeployVerifyError(
          'Declared Firestore index for ' +
            expected.collectionGroup +
            ' (' +
            expected.queryScope +
            ') is missing, mismatched, or not READY.',
        );
    }

    for (const expectedOverride of declared.data.fieldOverrides) {
      const match = remoteFields.find(
        (remote) =>
          parseCollectionGroup(remote.name) ===
            expectedOverride.collectionGroup &&
          parseFieldPath(remote.name) === expectedOverride.fieldPath,
      );
      if (!match)
        throw new DeployVerifyError(
          'Declared Firestore field override for ' +
            expectedOverride.collectionGroup +
            '.' +
            expectedOverride.fieldPath +
            ' is missing.',
        );
      if (expectedOverride.ttl && match.ttlConfig?.state !== 'ACTIVE')
        throw new DeployVerifyError(
          'Declared TTL field override for ' +
            expectedOverride.collectionGroup +
            '.' +
            expectedOverride.fieldPath +
            ' is not ACTIVE.',
        );
      const remoteFieldIndexes = match.indexConfig?.indexes ?? [];
      for (const expectedIdx of expectedOverride.indexes) {
        const idxFound = remoteFieldIndexes.some((ri) => {
          const first = ri.fields[0];
          return (
            ri.state === 'READY' &&
            (!expectedIdx.queryScope ||
              ri.queryScope === expectedIdx.queryScope) &&
            first?.fieldPath === expectedOverride.fieldPath &&
            first?.order === expectedIdx.order &&
            first?.arrayConfig === expectedIdx.arrayConfig
          );
        });
        if (!idxFound)
          throw new DeployVerifyError(
            'Declared field override index for ' +
              expectedOverride.collectionGroup +
              '.' +
              expectedOverride.fieldPath +
              ' is missing or not READY.',
          );
      }
    }

    return {
      declaredCount: declared.data.indexes.length,
      remoteCount: remoteIndexes.length,
      readyCount: remoteIndexes.length,
      nonReadyCount: 0,
      declaredFieldOverridesCount: declared.data.fieldOverrides.length,
      remoteFieldOverridesCount: remoteFields.length,
    };
  }
}

const appHostingBackendSchema = z.object({
  name: z.string().min(1),
  environment: z.string().min(1),
  codebase: z.object({
    repository: z.string().min(1),
  }),
});

const appHostingTrafficSchema = z.object({
  name: z.string().min(1).optional(),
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
});

const appHostingBuildSchema = z.object({
  name: z.string().min(1),
  state: z.string().min(1),
  source: z.object({
    codebase: z.object({
      hash: z.string().regex(SHA_REGEX),
      branch: z.string().optional(),
      commit: z.string().optional(),
    }),
  }),
});

const appHostingRolloutSchema = z.object({
  name: z.string().min(1),
  state: z.string().min(1),
  build: z.string().min(1),
});

async function verifyBackendAndRepo(
  read: MetadataRead,
  projectId: string,
  location: string,
  backendId: string,
  expectedEnvironment: DeployEnvironment,
) {
  if (!LOCATION_REGEX.test(location) || !BACKEND_ID_REGEX.test(backendId))
    throw new DeployVerifyError('Invalid App Hosting location or backend ID.');

  const expectedBackendName =
    'projects/' +
    projectId +
    '/locations/' +
    location +
    '/backends/' +
    backendId;
  const base =
    'https://firebaseapphosting.googleapis.com/v1beta/' + expectedBackendName;

  const backend = appHostingBackendSchema.safeParse(
    await read(base, 'App Hosting backend'),
  );
  if (!backend.success || backend.data.name !== expectedBackendName)
    throw new DeployVerifyError(
      'App Hosting backend ' +
        backendId +
        ' was not verified in ' +
        projectId +
        '.',
    );
  if (backend.data.environment !== expectedEnvironment)
    throw new DeployVerifyError(
      'App Hosting backend environment (' +
        backend.data.environment +
        ') does not match expected environment (' +
        expectedEnvironment +
        ').',
    );

  const repoRef = backend.data.codebase.repository;
  const repoPrefix = 'projects/' + projectId + '/locations/';
  if (
    !repoRef.startsWith(repoPrefix) ||
    !/\/connections\/[a-zA-Z0-9_-]+\/gitRepositoryLinks\/[a-zA-Z0-9_-]+$/.test(
      repoRef,
    )
  )
    throw new DeployVerifyError(
      'App Hosting backend repository link is outside the target project.',
    );

  const repoLink = z
    .object({
      name: z.literal(repoRef),
      cloneUri: z.string().regex(EXPECTED_REPO_CLONE_URI),
    })
    .safeParse(
      await read(
        'https://developerconnect.googleapis.com/v1/' + repoRef,
        'Developer Connect repository link',
      ),
    );
  if (!repoLink.success)
    throw new DeployVerifyError(
      'App Hosting backend is not connected to shlomoglik/hea-dogs-hotel.',
    );

  return {
    base,
    expectedBackendName,
    environment: backend.data.environment,
    repositoryUri: repoLink.data.cloneUri,
  };
}

function assertAutoRolloutsDisabled(
  rolloutPolicy: { codebaseBranch?: string; disabled?: boolean } | undefined,
  backendId: string,
): { autoRolloutBranch?: string; autoRolloutDisabled: boolean } {
  const hasBranch = Boolean(rolloutPolicy?.codebaseBranch);
  const disabled = rolloutPolicy?.disabled === true;
  if (hasBranch && !disabled)
    throw new DeployVerifyError(
      'Independent App Hosting automatic rollouts are still enabled on ' +
        backendId +
        ' (branch ' +
        rolloutPolicy?.codebaseBranch +
        '). Disable automatic rollouts in Firebase Console before CI/CD mutation.',
    );
  return {
    autoRolloutBranch: rolloutPolicy?.codebaseBranch,
    autoRolloutDisabled: disabled || !hasBranch,
  };
}

function isProjectBuildRef(
  buildRef: string,
  projectId: string,
  projectNumber: string,
  location: string,
  backendId: string,
): boolean {
  const suffix =
    '/locations/' + location + '/backends/' + backendId + '/builds/';
  for (const prefix of [
    'projects/' + projectId + suffix,
    'projects/' + projectNumber + suffix,
  ]) {
    if (
      buildRef.startsWith(prefix) &&
      /^[a-zA-Z0-9_-]+$/.test(buildRef.slice(prefix.length))
    ) {
      return true;
    }
  }
  return false;
}

// The traffic API may use project numbers while rollout listings use project
// IDs. Compare the build ID only after both full references independently match
// the verified project aliases, region and backend. Never compare suffixes alone.
function sameProjectBuildRef(
  left: string,
  right: string,
  projectId: string,
  projectNumber: string,
  location: string,
  backendId: string,
): boolean {
  return (
    isProjectBuildRef(left, projectId, projectNumber, location, backendId) &&
    isProjectBuildRef(right, projectId, projectNumber, location, backendId) &&
    left.slice(left.lastIndexOf('/') + 1) ===
      right.slice(right.lastIndexOf('/') + 1)
  );
}

export async function verifyAppHostingRollout(
  read: MetadataRead,
  projectId: string,
  projectNumber: string,
  location: string,
  backendId: string,
  expectedSha: string,
  expectedEnvironment: DeployEnvironment,
  poll: PollOptions = {},
) {
  assertCommitSha(expectedSha);
  const { base, environment, repositoryUri } = await verifyBackendAndRepo(
    read,
    projectId,
    location,
    backendId,
    expectedEnvironment,
  );

  const timeoutMs = poll.timeoutMs ?? 0;
  const intervalMs = poll.intervalMs ?? 5000;
  const sleep = poll.sleep ?? defaultSleep;
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const traffic = appHostingTrafficSchema.safeParse(
      await read(base + '/traffic', 'App Hosting traffic'),
    );
    if (!traffic.success)
      throw new DeployVerifyError(
        'Could not read App Hosting traffic configuration.',
      );

    const { autoRolloutBranch, autoRolloutDisabled } =
      assertAutoRolloutsDisabled(traffic.data.rolloutPolicy, backendId);

    const splits = traffic.data.current?.splits ?? [];
    const activeSplits = splits.filter((s) => s.percent > 0);
    const fullSplit =
      activeSplits.length === 1 && activeSplits[0].percent === 100
        ? activeSplits[0]
        : undefined;

    if (
      !fullSplit ||
      !isProjectBuildRef(
        fullSplit.build,
        projectId,
        projectNumber,
        location,
        backendId,
      )
    ) {
      if (Date.now() < deadline) {
        await sleep(intervalMs);
        continue;
      }
      throw new DeployVerifyError(
        'Expected 100% traffic split on a verified App Hosting build for ' +
          backendId +
          '.',
      );
    }

    const build = appHostingBuildSchema.safeParse(
      await read(
        'https://firebaseapphosting.googleapis.com/v1beta/' + fullSplit.build,
        'App Hosting active build',
      ),
    );
    if (!build.success || build.data.name !== fullSplit.build)
      throw new DeployVerifyError(
        'Active App Hosting build response failed schema validation (missing source.codebase.hash).',
      );

    if (build.data.state === 'FAILED')
      throw new DeployVerifyError(
        'Active App Hosting build ' + fullSplit.build + ' is FAILED.',
      );

    if (
      build.data.state !== 'READY' ||
      build.data.source.codebase.hash !== expectedSha
    ) {
      if (Date.now() < deadline) {
        await sleep(intervalMs);
        continue;
      }
      throw new DeployVerifyError(
        'App Hosting active build state (' +
          build.data.state +
          ') or resolved source.codebase.hash (' +
          build.data.source.codebase.hash +
          ') does not match expected revision ' +
          expectedSha +
          '.',
      );
    }

    const rollouts = await listAllPaginated(
      read,
      base + '/rollouts?pageSize=20',
      'App Hosting rollouts',
      'rollouts',
      appHostingRolloutSchema,
    );
    const forBuild = rollouts.filter((r) =>
      sameProjectBuildRef(
        r.build,
        fullSplit.build,
        projectId,
        projectNumber,
        location,
        backendId,
      ),
    );
    const failedRollout = forBuild.find(
      (r) => r.state === 'FAILED' || r.state === 'CANCELLED',
    );
    if (failedRollout)
      throw new DeployVerifyError(
        'App Hosting rollout ' +
          failedRollout.name +
          ' ended with state ' +
          failedRollout.state +
          '.',
      );

    const succeeded = forBuild.find((r) => r.state === 'SUCCEEDED');
    if (!succeeded) {
      if (Date.now() < deadline) {
        await sleep(intervalMs);
        continue;
      }
      throw new DeployVerifyError(
        'No SUCCEEDED App Hosting rollout found for active build ' +
          fullSplit.build +
          '.',
      );
    }

    return {
      backendId,
      location,
      environment,
      repositoryUri,
      activeBuild: fullSplit.build,
      rolloutName: succeeded.name,
      rolloutState: succeeded.state,
      commitHash: build.data.source.codebase.hash,
      trafficPercent: fullSplit.percent,
      autoRolloutBranch,
      autoRolloutDisabled,
    };
  }
}

async function verifyProjectAndDatabase(
  read: MetadataRead,
  projectId: string,
): Promise<{ projectNumber: string }> {
  const resource = 'projects/' + projectId;
  const project = z
    .object({
      projectId: z.literal(projectId),
      state: z.literal('ACTIVE'),
      projectNumber: z.string().regex(/^\d+$/),
    })
    .safeParse(
      await read(
        'https://firebase.googleapis.com/v1beta1/' + resource,
        'Firebase project',
      ),
    );
  if (!project.success)
    throw new DeployVerifyError(
      'Active Firebase project mismatch for ' + projectId + '.',
    );

  const dbName = resource + '/databases/(default)';
  const database = z
    .object({
      name: z.literal(dbName),
      type: z.literal('FIRESTORE_NATIVE'),
    })
    .safeParse(
      await read(
        'https://firestore.googleapis.com/v1/' + dbName,
        'Default Firestore database',
      ),
    );
  if (!database.success)
    throw new DeployVerifyError(
      'Expected (default) FIRESTORE_NATIVE database on ' + projectId + '.',
    );

  return { projectNumber: project.data.projectNumber };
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

  const state: { projectNumber?: string } = {};
  const checkedRead: MetadataRead = async (url, label) => {
    assertMetadataUrl(url, options.projectId, state.projectNumber);
    return read(url, label);
  };

  const { projectNumber } = await verifyProjectAndDatabase(
    checkedRead,
    options.projectId,
  );
  state.projectNumber = projectNumber;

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
    options.poll,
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
        projectNumber: z.literal(projectNumber),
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
      projectNumber,
      options.appHosting.location,
      options.appHosting.backendId,
      options.commitSha,
      options.environment,
      options.poll,
    );
  }

  return {
    environment: options.environment,
    projectId: options.projectId,
    projectNumber,
    commitSha: options.commitSha,
    verifiedAt: new Date().toISOString(),
    firestoreRuleset,
    ...(storageRuleset ? { storageRuleset } : {}),
    indexSummary,
    ...(appHostingEvidence ? { appHosting: appHostingEvidence } : {}),
  };
}

// Fail-closed pre-mutation gate + rollback evidence capture.
// Refuses to proceed if required prior metadata cannot be retrieved or if
// independent App Hosting automatic rollouts are still enabled.
export async function preflightDeployment(
  read: MetadataRead,
  options: PreflightOptions,
): Promise<PreDeploySnapshot> {
  assertDeployTarget(
    options.environment,
    options.projectId,
    options.appHosting?.backendId,
  );
  const state: { projectNumber?: string } = {};
  const checkedRead: MetadataRead = async (url, label) => {
    assertMetadataUrl(url, options.projectId, state.projectNumber);
    return read(url, label);
  };

  const { projectNumber } = await verifyProjectAndDatabase(
    checkedRead,
    options.projectId,
  );
  state.projectNumber = projectNumber;

  const previousFirestoreRuleset = await readRulesetName(
    checkedRead,
    options.projectId,
    'cloud.firestore',
    'Firestore',
  );

  let previousStorageRuleset: string | null = null;
  if (options.storageBucket) {
    previousStorageRuleset = await readRulesetName(
      checkedRead,
      options.projectId,
      'firebase.storage/' + options.storageBucket,
      'Storage',
    );
  }

  let previousAppHosting: PreDeploySnapshot['previousAppHosting'] = null;
  if (options.appHosting) {
    const { backendId, location } = options.appHosting;
    const { base, environment, repositoryUri } = await verifyBackendAndRepo(
      checkedRead,
      options.projectId,
      location,
      backendId,
      options.environment,
    );

    const traffic = appHostingTrafficSchema.safeParse(
      await checkedRead(base + '/traffic', 'App Hosting traffic'),
    );
    if (!traffic.success)
      throw new DeployVerifyError(
        'Could not read App Hosting traffic configuration during preflight.',
      );

    const { autoRolloutBranch, autoRolloutDisabled } =
      options.allowAutoRolloutEnabled
        ? {
            autoRolloutBranch: traffic.data.rolloutPolicy?.codebaseBranch,
            autoRolloutDisabled:
              traffic.data.rolloutPolicy?.disabled === true ||
              !traffic.data.rolloutPolicy?.codebaseBranch,
          }
        : assertAutoRolloutsDisabled(traffic.data.rolloutPolicy, backendId);

    const activeSplit = traffic.data.current?.splits.find(
      (s) => s.percent > 0,
    );
    const activeBuild = activeSplit?.build ?? null;
    let commitHash: string | null = null;

    if (activeBuild) {
      if (
        !isProjectBuildRef(
          activeBuild,
          options.projectId,
          projectNumber,
          location,
          backendId,
        )
      )
        throw new DeployVerifyError(
          'Unexpected active App Hosting build reference during preflight.',
        );
      const build = appHostingBuildSchema.safeParse(
        await checkedRead(
          'https://firebaseapphosting.googleapis.com/v1beta/' + activeBuild,
          'App Hosting previous build',
        ),
      );
      if (!build.success || build.data.name !== activeBuild)
        throw new DeployVerifyError(
          'Could not read source.codebase.hash for active App Hosting build during preflight.',
        );
      commitHash = build.data.source.codebase.hash;
    }

    previousAppHosting = {
      backendId,
      location,
      environment,
      repositoryUri,
      activeBuild,
      commitHash,
      autoRolloutBranch,
      autoRolloutDisabled,
    };
  }

  return {
    environment: options.environment,
    projectId: options.projectId,
    projectNumber,
    capturedAt: new Date().toISOString(),
    previousFirestoreRuleset,
    previousStorageRuleset,
    previousAppHosting,
  };
}
