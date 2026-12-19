import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { stagingProject as projectId } from '../../src/lib/firebase/target';
import { apiKey, appId, buildEnv, clean, sentinel } from './fixture';

const build = spawnSync(
  process.execPath,
  [require.resolve('next/dist/bin/next'), 'build', '--webpack'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      ...clean,
      ...buildEnv,
      HEA_STAGING_STAFF_UIDS: sentinel,
      FIREBASE_WEBAPP_CONFIG: JSON.stringify({
        projectId,
        apiKey,
        appId,
        authDomain: projectId + '.firebaseapp.com',
        unused: sentinel,
      }),
    },
  },
);
if (build.status !== 0) process.exit(1);
const expected = new Set([
  projectId,
  apiKey,
  appId,
  projectId + '.firebaseapp.com',
]);
for (const name of readdirSync('.next/static', {
  recursive: true,
  encoding: 'utf8',
})) {
  if (!name.endsWith('.js')) continue;
  const code = readFileSync(join('.next/static', name), 'utf8');
  if (code.includes(sentinel))
    throw new Error('Unexpected private value in browser bundle.');
  for (const value of expected)
    if (code.includes(value)) expected.delete(value);
}
if (expected.size) throw new Error('Missing Staging browser configuration.');
