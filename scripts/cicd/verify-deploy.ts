import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { applicationDefault } from 'firebase-admin/app';
import {
  assertMetadataUrl,
  DeployEnvironment,
  DeployVerifyError,
  MetadataRead,
  preflightDeployment,
  verifyDeployment,
} from './verify';

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf('--' + name);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(name: string): boolean {
  return process.argv.includes('--' + name);
}

async function createCiReader(projectId: string): Promise<MetadataRead> {
  if (!process.env.GITHUB_ACTIONS)
    throw new DeployVerifyError(
      'scripts/cicd/verify-deploy.ts is for trusted GitHub Actions WIF runs only. Use npm run check:staging locally.',
    );
  const token = await applicationDefault().getAccessToken();
  return async (url, label) => {
    assertMetadataUrl(url, projectId);
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + token.access_token,
        'x-goog-user-project': projectId,
      },
    });
    if (!response.ok)
      throw new DeployVerifyError(
        label + ' check failed (HTTP ' + response.status + ').',
      );
    return response.json();
  };
}

function writeJson(outPath: string, payload: unknown) {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
}

async function main() {
  const mode = process.argv[2];
  const envName = arg('env') as DeployEnvironment | undefined;
  const projectId = arg('project');
  if (
    !['preflight', 'verify'].includes(mode || '') ||
    !['staging', 'production'].includes(envName || '') ||
    !projectId
  )
    throw new DeployVerifyError(
      'Usage: tsx scripts/cicd/verify-deploy.ts <preflight|verify> --env <staging|production> --project <projectId> [--sha <40-char-sha>] [--backend <id> --location <region>] [--storage-bucket <bucket>] [--verify-storage] [--skip-apphosting] [--poll-timeout-ms <ms>] [--out <file>]',
    );

  const backendId = arg('backend');
  const location = arg('location');
  const storageBucket = arg('storage-bucket');
  const outPath = arg('out');
  const pollTimeoutMs = Number(arg('poll-timeout-ms') ?? '300000');
  const appHosting =
    !hasFlag('skip-apphosting') && backendId && location
      ? { backendId, location }
      : undefined;

  const read = await createCiReader(projectId);

  if (mode === 'preflight') {
    const snapshot = await preflightDeployment(read, {
      environment: envName as DeployEnvironment,
      projectId,
      storageBucket,
      appHosting,
      allowAutoRolloutEnabled: hasFlag('allow-auto-rollout-enabled'),
    });
    if (outPath) writeJson(outPath, snapshot);
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  const commitSha = arg('sha');
  if (!commitSha)
    throw new DeployVerifyError('verify mode requires --sha <40-char-sha>.');

  const evidence = await verifyDeployment(read, {
    environment: envName as DeployEnvironment,
    projectId,
    commitSha,
    localFirestoreRules: readFileSync('firestore.rules', 'utf8'),
    localFirestoreIndexesJson: readFileSync('firestore.indexes.json', 'utf8'),
    localStorageRules: hasFlag('verify-storage')
      ? readFileSync('storage.rules', 'utf8')
      : undefined,
    storageBucket,
    appHosting,
    poll: {
      timeoutMs: Number.isFinite(pollTimeoutMs) ? pollTimeoutMs : 300000,
      intervalMs: 10000,
    },
  });
  if (outPath) writeJson(outPath, evidence);
  console.log(JSON.stringify(evidence, null, 2));
}

main().catch((err: unknown) => {
  console.error(
    err instanceof DeployVerifyError
      ? err.message
      : 'Deployment verification failed.',
  );
  process.exitCode = 1;
});
