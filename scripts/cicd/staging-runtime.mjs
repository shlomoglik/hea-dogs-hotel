// Standalone so an approved historical checkout cannot downgrade this check.
const project = 'hea-dogs-hotel-staging';
const runtime = `firebase-app-hosting-compute@${project}.iam.gserviceaccount.com`;
const deployer = `hea-staging-deployer@${project}.iam.gserviceaccount.com`;
const permission = 'iam.serviceAccounts.actAs';
const { STAGING_APPHOSTING_LOCATION: region, WIF_ACCESS_TOKEN: token } =
  process.env;

class PreflightError extends Error {}

async function request(url, label, body) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: 'Bearer ' + token,
      'x-goog-user-project': project,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new PreflightError(`${label} failed (HTTP ${response.status}).`);
  return response.json();
}

async function main() {
  if (
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.EXPECTED_PROJECT !== project ||
    process.env.EXPECTED_BACKEND !== 'hea-staging' ||
    process.env.GCP_DEPLOYER_SA !== deployer ||
    !region ||
    !/^[a-z]+-[a-z]+[0-9]+$/.test(region) ||
    !token
  )
    throw new PreflightError(
      'Check Staging project, backend, region and WIF deployer configuration.',
    );

  const name = `projects/${project}/locations/${region}/backends/hea-staging`;
  const backend = await request(
    `https://firebaseapphosting.googleapis.com/v1beta/${name}`,
    'Staging backend lookup',
  );
  const resource = `projects/${project}/serviceAccounts/${runtime}`;
  if (
    backend?.name !== name ||
    backend.environment !== 'staging' ||
    (backend.serviceAccount !== runtime && backend.serviceAccount !== resource)
  )
    throw new PreflightError(
      `Expected ${name} in staging with runtime ${runtime}. Check backend configuration before changing IAM.`,
    );

  const result = await request(
    `https://iam.googleapis.com/v1/${resource}:testIamPermissions`,
    'Runtime permission check',
    { permissions: [permission] },
  );
  if (
    !Array.isArray(result?.permissions) ||
    result.permissions.length !== 1 ||
    result.permissions[0] !== permission
  )
    throw new PreflightError(
      `Owner must verify the resource-level Service Account User binding for ${deployer} on ${runtime}.`,
    );

  console.log(
    `Staging WIF caller confirmed ${permission} on ${runtime}. Rollout unverified.`,
  );
}

main().catch((error) => {
  // Never print transport errors, response bodies or credentials.
  const reason =
    error instanceof PreflightError
      ? error.message
      : 'Check WIF, network and API responses.';
  console.error(
    `Staging ${permission} unconfirmed. ${reason} See docs/cicd.md.`,
  );
  process.exitCode = 1;
});
