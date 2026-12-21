import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import {
  stagingImageBucket,
  stagingProject,
} from '../../src/lib/firebase/target';

export const appId = '1:1234:web:abcd';
export const apiKey = 'synthetic-stage-browser';
export const sentinel = 'synthetic-do-not-bundle';
export const baseURL = 'http://127.0.0.1:3410';

// Exercise the actual deployment file with synthetic system variables.
const config = parse(readFileSync('apphosting.staging.yaml', 'utf8'));
export const buildEnv: Record<string, string> = {};
export const runtimeEnv: Record<string, string> = {};
for (const row of config.env) {
  // The App Hosting buildpack rejects an empty value even when the CLI parses it.
  if (
    row.availability?.length !== 1 ||
    !['BUILD', 'RUNTIME'].includes(row.availability[0]) ||
    typeof row.value !== 'string' ||
    !row.value.trim() ||
    'secret' in row
  )
    throw new Error(
      'Expected a nonempty project marker with one explicit phase',
    );
  const env = row.availability[0] === 'BUILD' ? buildEnv : runtimeEnv;
  env[row.variable] = row.value;
}
if (
  buildEnv.HEA_BUILD_PROJECT !== stagingProject ||
  Object.keys(buildEnv).length !== 1 ||
  runtimeEnv.HEA_RUNTIME_PROJECT !== stagingProject ||
  Object.keys(runtimeEnv).length !== 1 ||
  config.env.length !== 2
)
  throw new Error('Invalid Staging build or runtime settings');

export const optedIn = process.env.HEA_TEST_STAGING_FEATURES === '1';
if (optedIn) {
  buildEnv.HEA_STAGING_PHOTO_BUCKET = stagingImageBucket;
  runtimeEnv.HEA_STAGING_PHOTO_BUCKET = stagingImageBucket;
  buildEnv.HEA_STAGING_SIGN_IN_ORIGIN =
    'https://demo--hea-dogs-hotel-staging.us-central1.hosted.app';
}

export const clean = {
  FIREBASE_CONFIG: JSON.stringify({ projectId: stagingProject }),
  FIREBASE_WEBAPP_CONFIG: '',
  GCLOUD_PROJECT: stagingProject,
  GOOGLE_CLOUD_PROJECT: stagingProject,
  GOOGLE_APPLICATION_CREDENTIALS: '',
  FIREBASE_ADMIN_PRIVATE_KEY: '',
  FIREBASE_ADMIN_CLIENT_EMAIL: '',
  FIREBASE_AUTH_EMULATOR_HOST: '',
  FIRESTORE_EMULATOR_HOST: '',
  HEA_STAGING_PHOTO_BUCKET: '',
  HEA_STAGING_SIGN_IN_ORIGIN: '',
  FIREBASE_STORAGE_EMULATOR_HOST: '',
  STORAGE_EMULATOR_HOST: '',
  HEA_BUILD_PROJECT: '',
  HEA_RUNTIME_PROJECT: '',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: '',
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: '',
  NEXT_PUBLIC_FIREBASE_APP_ID: '',
  NEXT_PUBLIC_FIREBASE_API_KEY: '',
  HEA_STAGING_STAFF_UIDS: '',
  HEA_STAGING_ADMIN_UIDS: '',
  METADATA_SERVER_DETECTION: 'none',
  NEXT_TELEMETRY_DISABLED: '1',
};
