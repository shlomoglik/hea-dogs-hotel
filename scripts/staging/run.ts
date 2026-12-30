import { loadSettings } from './settings';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { applicationDefault } from 'firebase-admin/app';
import {
  stagingFeatureSettings,
  stagingProject as project,
} from '../../src/lib/firebase/target';
import { assertLocalAdc, checkStaging, StagingError } from './check';

async function run() {
  if (existsSync('.env.local.staging'))
    loadSettings(readFileSync('.env.local.staging', 'utf8'), process.env);
  const action = process.argv[2];
  if (!['check', 'dev'].includes(action) || process.argv.length !== 3)
    throw new StagingError(
      'Use npm run check:staging or npm run dev:staging without arguments.',
    );
  const { bucket, origin } = stagingFeatureSettings(process.env);
  if (
    process.env.FIREBASE_STORAGE_EMULATOR_HOST ||
    process.env.STORAGE_EMULATOR_HOST ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    process.env.FIRESTORE_EMULATOR_HOST
  )
    throw new StagingError(
      'Open a separate terminal outside the emulator suite.',
    );
  const folder = join(homedir(), '.config', project);
  const adc = join(folder, 'application_default_credentials.json');
  if (!existsSync(adc))
    throw new StagingError(
      'Staging sign-in required. Follow docs/staging.md to configure isolated Google ADC.',
    );
  assertLocalAdc(readFileSync(adc, 'utf8'));
  // Ignore default project, old Admin credentials and role settings. Empty
  // strings also prevent Next from loading these values from a local env file.
  Object.assign(process.env, {
    CLOUDSDK_CONFIG: folder,
    GOOGLE_APPLICATION_CREDENTIALS: adc,
    GOOGLE_CLOUD_PROJECT: project,
    GCLOUD_PROJECT: project,
    GOOGLE_CLOUD_QUOTA_PROJECT: project,
    FIREBASE_CONFIG: JSON.stringify({ projectId: project }),
    FIREBASE_ADMIN_PRIVATE_KEY: '',
    FIREBASE_ADMIN_CLIENT_EMAIL: '',
    FIREBASE_TOKEN: '',
    FIREBASE_AUTH_EMULATOR_HOST: '',
    FIRESTORE_EMULATOR_HOST: '',
    ADMIN_UIDS: '',
    HEA_DEMO_PASSWORD: '',
    HEA_STAGING_ADMIN_UIDS: process.env.HEA_STAGING_ADMIN_UIDS || '',
  });
  const token = await applicationDefault().getAccessToken();
  const { web, localhost } = await checkStaging(
    async (url, label) => {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: 'Bearer ' + token.access_token,
          'x-goog-user-project': project,
        },
      });
      if (!response.ok)
        throw new StagingError(
          label +
            ' check failed (HTTP ' +
            response.status +
            '). See docs/staging.md.',
        );
      return response.json();
    },
    readFileSync('firestore.rules', 'utf8'),
    process.env.HEA_STAGING_WEB_APP_ID,
    {
      origin,
      storageRules: bucket ? readFileSync('storage.rules', 'utf8') : undefined,
    },
  );
  console.log(
    project +
      ' verified. Web App, Email/Password, default database and restrictive rules match.',
  );
  if (!localhost)
    console.warn(
      'localhost is absent from authorized domains. See docs/staging.md before using redirect flows.',
    );
  if (bucket)
    console.log(
      'Storage metadata and rules match. Runtime IAM proof remains separate.',
    );
  if (origin)
    console.log(
      'Google, email-link and authorized hosted origin metadata verified.',
    );
  if (action === 'check') return;
  const result = spawnSync(
    process.execPath,
    [
      require.resolve('next/dist/bin/next'),
      'dev',
      '--hostname',
      'localhost',
      '--port',
      '3400',
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        ...web,
        HEA_BUILD_PROJECT: project,
        HEA_STAGING_PHOTO_BUCKET: '',
        HEA_STAGING_SIGN_IN_ORIGIN: '',
        HEA_RUNTIME_PROJECT: project,
        FIREBASE_WEBAPP_CONFIG: JSON.stringify({
          projectId: project,
          appId: web.NEXT_PUBLIC_FIREBASE_APP_ID,
          apiKey: web.NEXT_PUBLIC_FIREBASE_API_KEY,
          authDomain: web.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
        }),
        NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: '',
        NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '',
      },
    },
  );
  process.exitCode = result.status ?? 1;
}

run().catch((e: unknown) => {
  console.error(
    e instanceof StagingError
      ? e.message
      : 'Staging preflight failed. Verify isolated ADC and network access. No service was started.',
  );
  process.exitCode = 1;
});
