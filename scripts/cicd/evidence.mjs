import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHA_REGEX = /^[0-9a-f]{40}$/;
const STAGING_PROJECT = 'hea-dogs-hotel-staging';
const STAGING_BACKEND = 'hea-staging';
const EXPECTED_REPO_URI =
  /^https:\/\/github\.com\/shlomoglik\/hea-dogs-hotel(?:\.git)?$/;
const CREDENTIAL_PATTERN =
  /private_key|external_account|access_token|credential_source|refresh_token|client_secret|Bearer\s+[A-Za-z0-9._~+/-]+/;

export function validateStagingReleaseEvidence(rawJson, expectedSha) {
  if (!SHA_REGEX.test(expectedSha)) {
    throw new Error('Expected a 40-character lowercase target SHA.');
  }
  let data;
  try {
    data = JSON.parse(rawJson);
  } catch {
    throw new Error('Staging release evidence is not valid JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Staging release evidence must be a JSON object.');
  }
  if (data.environment !== 'staging') {
    throw new Error('Staging release evidence environment must be "staging".');
  }
  if (data.projectId !== STAGING_PROJECT) {
    throw new Error(
      'Staging release evidence projectId must be ' + STAGING_PROJECT + '.',
    );
  }
  if (
    typeof data.projectNumber !== 'string' ||
    !/^\d+$/.test(data.projectNumber)
  ) {
    throw new Error('Staging release evidence missing valid projectNumber.');
  }
  if (data.commitSha !== expectedSha) {
    throw new Error(
      'Staging release evidence commitSha does not match candidate SHA.',
    );
  }
  if (
    typeof data.verifiedAt !== 'string' ||
    Number.isNaN(Date.parse(data.verifiedAt))
  ) {
    throw new Error('Staging release evidence missing valid verifiedAt.');
  }
  if (
    typeof data.firestoreRuleset !== 'string' ||
    !/^projects\/hea-dogs-hotel-staging\/rulesets\/[a-zA-Z0-9_-]+$/.test(
      data.firestoreRuleset,
    )
  ) {
    throw new Error(
      'Staging release evidence missing verified Staging firestoreRuleset.',
    );
  }
  const idx = data.indexSummary;
  if (
    !idx ||
    typeof idx !== 'object' ||
    idx.nonReadyCount !== 0 ||
    typeof idx.readyCount !== 'number' ||
    typeof idx.declaredCount !== 'number' ||
    idx.readyCount < idx.declaredCount
  ) {
    throw new Error(
      'Staging release evidence does not prove all Firestore indexes are READY.',
    );
  }
  const ah = data.appHosting;
  if (!ah || typeof ah !== 'object') {
    throw new Error(
      'Staging release evidence missing App Hosting rollout verification.',
    );
  }
  if (ah.backendId !== STAGING_BACKEND) {
    throw new Error(
      'Staging release evidence backendId must be ' + STAGING_BACKEND + '.',
    );
  }
  if (ah.environment !== 'staging') {
    throw new Error(
      'Staging release evidence App Hosting environment must be "staging".',
    );
  }
  if (
    typeof ah.repositoryUri !== 'string' ||
    !EXPECTED_REPO_URI.test(ah.repositoryUri)
  ) {
    throw new Error(
      'Staging release evidence App Hosting repositoryUri mismatch.',
    );
  }
  if (
    typeof ah.activeBuild !== 'string' ||
    !new RegExp(
      '^projects/(hea-dogs-hotel-staging|' +
        data.projectNumber +
        ')/locations/[a-z]+-[a-z]+[0-9]+/backends/hea-staging/builds/[a-zA-Z0-9_-]+$',
    ).test(ah.activeBuild)
  ) {
    throw new Error('Staging release evidence activeBuild is invalid.');
  }
  if (
    typeof ah.rolloutName !== 'string' ||
    !new RegExp(
      '^projects/(hea-dogs-hotel-staging|' +
        data.projectNumber +
        ')/locations/[a-z]+-[a-z]+[0-9]+/backends/hea-staging/rollouts/[a-zA-Z0-9_-]+$',
    ).test(ah.rolloutName)
  ) {
    throw new Error('Staging release evidence rolloutName is invalid.');
  }
  if (ah.rolloutState !== 'SUCCEEDED') {
    throw new Error(
      'Staging release evidence rolloutState must be SUCCEEDED.',
    );
  }
  if (ah.commitHash !== expectedSha) {
    throw new Error(
      'Staging release evidence App Hosting commitHash does not match candidate SHA.',
    );
  }
  if (ah.trafficPercent !== 100) {
    throw new Error(
      'Staging release evidence trafficPercent must be 100.',
    );
  }
  if (ah.autoRolloutDisabled !== true) {
    throw new Error(
      'Staging release evidence must confirm automatic rollouts are disabled.',
    );
  }
  return data;
}

export function assertArtifactClean(content, filePath, workspaceDir, credsPath) {
  if (workspaceDir) {
    const absWorkspace = resolve(workspaceDir);
    if (credsPath) {
      const absCreds = resolve(credsPath);
      if (
        absCreds === absWorkspace ||
        absCreds.startsWith(absWorkspace + sep)
      ) {
        throw new Error(
          'Temporary credential file must be relocated outside GITHUB_WORKSPACE.',
        );
      }
    }
    if (existsSync(absWorkspace)) {
      const stray = readdirSync(absWorkspace).find((name) =>
        /^gha-creds-.*\.json$/.test(name),
      );
      if (stray) {
        throw new Error(
          'Stray temporary credential file remains in GITHUB_WORKSPACE: ' +
            stray,
        );
      }
    }
  }
  if (CREDENTIAL_PATTERN.test(content)) {
    throw new Error(
      'Refusing to upload artifact containing credential material: ' + filePath,
    );
  }
}

function cli() {
  const mode = process.argv[2];
  const arg = (name) => {
    const i = process.argv.indexOf('--' + name);
    return i !== -1 && i + 1 < process.argv.length
      ? process.argv[i + 1]
      : undefined;
  };
  if (mode === 'validate-staging') {
    const sha = arg('sha') || '';
    const file = arg('file') || '';
    if (!file) throw new Error('Missing --file argument.');
    const raw = readFileSync(file, 'utf8');
    validateStagingReleaseEvidence(raw, sha);
    console.log('Verified Staging release evidence for ' + sha);
    return;
  }
  if (mode === 'scan-artifacts') {
    const files = process.argv.slice(3);
    for (const file of files) {
      const raw = readFileSync(file, 'utf8');
      assertArtifactClean(
        raw,
        file,
        process.env.GITHUB_WORKSPACE,
        process.env.GOOGLE_APPLICATION_CREDENTIALS,
      );
    }
    console.log('Artifact credential scan passed.');
    return;
  }
  throw new Error(
    'Usage: node scripts/cicd/evidence.mjs <validate-staging --sha <sha> --file <path> | scan-artifacts <file...>>',
  );
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1]
) {
  try {
    cli();
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'Validation failed.');
    process.exitCode = 1;
  }
}
