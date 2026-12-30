import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const project = 'demo-hea-boarding';
const env = {
  ...process.env,
  HEA_BUILD_PROJECT: '',
  HEA_LOCAL_MCP_CONNECTIONS: '',
  HEA_LOCAL_MCP_OAUTH_PROOF: '',
  HEA_RUNTIME_PROJECT: '',
  HEA_STAGING_STAFF_UIDS: '',
  HEA_STAGING_ADMIN_UIDS: '',
  FIREBASE_WEBAPP_CONFIG: '',
  FIREBASE_TOKEN: '',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: project,
  NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-local-only',
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'localhost',
  NEXT_PUBLIC_FIREBASE_APP_ID: 'demo-local-only',
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: '',
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '',
  FIREBASE_ADMIN_PRIVATE_KEY: '',
  FIREBASE_ADMIN_CLIENT_EMAIL: '',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180',
  FIREBASE_STORAGE_EMULATOR_HOST: '',
  STORAGE_EMULATOR_HOST: '',
  GCLOUD_PROJECT: project,
  GOOGLE_CLOUD_PROJECT: project,
  NEXT_TELEMETRY_DISABLED: '1',
  METADATA_SERVER_DETECTION: 'none',
  STAFF_UIDS: 'demo-desk',
  ADMIN_UIDS: 'demo-manager,demo-publisher',
  HEA_DEMO_TERMS_PUBLISHER_UIDS: 'demo-publisher',
};
// Defined empty values prevent Next from reloading these from .env.local.
env.GOOGLE_APPLICATION_CREDENTIALS = '';
env.FIREBASE_CONFIG = '';

const { emulators } = JSON.parse(readFileSync('firebase.json', 'utf8'));
for (const [service, port] of [
  ['auth', 9099],
  ['firestore', 8180],
  ['storage', 9199],
]) {
  if (
    emulators[service]?.host !== '127.0.0.1' ||
    emulators[service]?.port !== port
  )
    throw new Error('Unexpected emulator host');
}
function run(command, args) {
  const result = spawnSync(command, args, { env, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
// Firebase prints synthetic mailbox action URLs while running Auth. Keep that
// output out of the MCP test transcript; tests use the loopback OOB API.
function runPrivateMcpTests(command, args) {
  const debug = mkdtempSync(join(tmpdir(), 'hea-mcp-emulators-'));
  const child = spawn(command, args, {
    env: { ...env, FIREBASE_DEBUG_PATH: debug },
    stdio: ['inherit', 'pipe', 'pipe'],
  });
  for (const [input, output] of [
    [child.stdout, process.stdout],
    [child.stderr, process.stderr],
  ]) {
    createInterface({ input }).on('line', (line) => {
      if (!/oobCode(?:=|%3D)/i.test(line)) output.write(line + '\n');
    });
  }
  child.on('error', () => {
    console.error('Could not start the local MCP emulator suite.');
    process.exitCode = 1;
  });
  child.on('close', (status) => {
    rmSync(debug, { recursive: true, force: true });
    process.exitCode = status ?? 1;
  });
}
const which = process.argv[2];
const persistence = which === 'mcp-oauth-persistence';
const oauth = which === 'mcp-oauth' || persistence;
if (oauth) {
  if (process.env.HEA_LOCAL_MCP_OAUTH_PROOF !== '1' || !process.env.HEA_TEST_OIDC_PROVIDER)
    throw new Error('Enable the OAuth proof explicitly and supply the reference issuer entry.');
  if (persistence && process.env.HEA_LOCAL_OIDC_PERSISTENCE !== '1')
    throw new Error('Enable the local issuer persistence proof explicitly.');
  env.HEA_LOCAL_MCP_OAUTH_PROOF = '1';
}
const browserBinding = which === 'mcp-oidc-browser-binding';
if (browserBinding && process.env.HEA_LOCAL_OIDC_BROWSER !== '1')
  throw new Error('Enable the local browser interaction binding proof explicitly.');
if (browserBinding) {
  env.HEA_LOCAL_OIDC_ISSUER = 'http://127.0.0.1:3312';
  env.HEA_LOCAL_MCP_OAUTH_PROOF = '1';
}
const mcp = which === 'mcp' || oauth || browserBinding;
if (which === 'build') run('next', ['build', '--webpack']);
else if (which === 'manager-notifications') run('tsx', ['scripts/simulate-manager-notifications.ts']);
else if (which === 'mcp-client') {
  env.HEA_LOCAL_MCP_CONNECTIONS = '1';
  run('tsx', ['scripts/mcp/local-client.ts']);
}
else if (which === 'email-retry') run('tsx', ['scripts/retry-email.ts']);
else if (which === 'test' || which === 'dev' || which === 'kennels' || mcp) {
  if (mcp || (which === 'dev' && process.env.HEA_LOCAL_MCP_CONNECTIONS === '1'))
    env.HEA_LOCAL_MCP_CONNECTIONS = '1';
  // Let the emulator suite provide its own host variables to the child process.
  delete env.FIREBASE_AUTH_EMULATOR_HOST;
  delete env.FIRESTORE_EMULATOR_HOST;
  delete env.FIREBASE_STORAGE_EMULATOR_HOST;
  delete env.STORAGE_EMULATOR_HOST;
  const launch = mcp ? runPrivateMcpTests : run;
  launch('firebase', [
    'emulators:exec',
    '--project',
    project,
    '--only',
    mcp || which === 'kennels' ? 'auth,firestore' : 'auth,firestore,storage',
    which === 'kennels'
      ? process.argv[3] === '--regression'
        ? 'playwright test /access.e2e.ts booking-signals.e2e.ts firestore.e2e.ts operations.e2e.ts realtime.e2e.ts day-care.e2e.ts slow-navigation.e2e.ts'
        : 'playwright test kennels.e2e.ts'
      : which === 'dev'
      ? 'tsx scripts/review.ts && next dev -H 127.0.0.1 -p 3300'
      : which === 'mcp'
        ? 'playwright test mcp.e2e.ts mcp-inspector.e2e.ts mcp-connections.e2e.ts mcp-handoff.e2e.ts'
        : browserBinding ? 'playwright test mcp-oidc-browser-binding.e2e.ts'
          : persistence ? 'playwright test mcp-oidc-persistence.e2e.ts'
          : oauth ? 'playwright test mcp-oauth.e2e.ts' : 'playwright test',
  ]);
} else throw new Error('Choose build, test, kennels, mcp, mcp-oauth, mcp-oauth-persistence, mcp-client, dev, email-retry or manager-notifications');
