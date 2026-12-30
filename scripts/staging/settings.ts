import { parseEnv } from 'node:util';

// Keep credentials, project selection and emulator switches outside this file.
export function loadSettings(
  source: string,
  env: Record<string, string | undefined>,
) {
  const values = parseEnv(source);
  for (const key of [
    'HEA_STAGING_ADMIN_UIDS',
    'HEA_STAGING_PHOTO_BUCKET',
    'HEA_STAGING_SIGN_IN_ORIGIN',
    'HEA_STAGING_WEB_APP_ID',
  ]) {
    if (env[key] === undefined && values[key] !== undefined)
      env[key] = values[key];
  }
}
