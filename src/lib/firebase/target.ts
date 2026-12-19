export const stagingProject = 'hea-dogs-hotel-staging';
export const demoProject = 'demo-hea-boarding';
type IEnv = Record<string, string | undefined>;

function configObject(raw: string | undefined): Record<string, unknown> {
  try {
    const value = JSON.parse(raw || '');
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value;
  } catch {
    // Never include config contents or parser input in diagnostics.
  }
  throw new Error('Invalid Firebase configuration');
}

// Only public browser settings can cross the Next.js build boundary.
export function stagingWebConfig(raw: string | undefined) {
  const { projectId, appId, authDomain, apiKey } = configObject(raw);
  if (
    projectId !== stagingProject ||
    authDomain !== stagingProject + '.firebaseapp.com' ||
    typeof appId !== 'string' ||
    !/^1:\d+:web:[a-zA-Z0-9]+$/.test(appId) ||
    typeof apiKey !== 'string' ||
    !apiKey.trim()
  )
    throw new Error('Expected a Staging Firebase Web App');
  return {
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: stagingProject,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: authDomain,
    NEXT_PUBLIC_FIREBASE_APP_ID: appId,
    NEXT_PUBLIC_FIREBASE_API_KEY: apiKey,
  };
}

function assertStaging(env: IEnv) {
  const projects = [env.GCLOUD_PROJECT, env.GOOGLE_CLOUD_PROJECT];
  if (env.FIREBASE_CONFIG)
    projects.push(String(configObject(env.FIREBASE_CONFIG).projectId ?? ''));
  if (
    projects.some((id) => id && id !== stagingProject) ||
    env.FIREBASE_AUTH_EMULATOR_HOST ||
    env.FIRESTORE_EMULATOR_HOST ||
    (env.K_SERVICE && env.GOOGLE_APPLICATION_CREDENTIALS) ||
    env.FIREBASE_ADMIN_CLIENT_EMAIL ||
    env.FIREBASE_ADMIN_PRIVATE_KEY
  )
    throw new Error('Conflicting Firebase Staging configuration');
}

export function browserSettings(env: IEnv): Record<string, string> {
  if (!env.HEA_BUILD_PROJECT) {
    if (
      env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === stagingProject ||
      (env.FIREBASE_WEBAPP_CONFIG &&
        configObject(env.FIREBASE_WEBAPP_CONFIG).projectId === stagingProject)
    ) {
      throw new Error('Use the Staging build configuration');
    }
    return {};
  }
  if (env.HEA_BUILD_PROJECT !== stagingProject)
    throw new Error('Unknown Firebase build target');
  assertStaging(env);
  const web = stagingWebConfig(env.FIREBASE_WEBAPP_CONFIG);
  for (const [name, value] of Object.entries(web)) {
    if (env[name] && env[name] !== value)
      throw new Error('Mismatched Staging browser settings');
  }
  return web;
}

// The API and the private projection used by Firestore rules must agree.
// A Staging identity never inherits privileges from another project's lists.
function staffLists(env: IEnv) {
  const ids = (list?: string) =>
    list
      ?.split(',')
      .map((id) => id.trim())
      .filter(Boolean) ?? [];
  const staging = env.HEA_RUNTIME_PROJECT === stagingProject;
  return {
    admin: ids(staging ? env.HEA_STAGING_ADMIN_UIDS : env.ADMIN_UIDS),
    staff: ids(staging ? env.HEA_STAGING_STAFF_UIDS : env.STAFF_UIDS),
  };
}

export function roleFor(uid: string, env: IEnv) {
  const lists = staffLists(env);
  if (lists.admin.includes(uid)) return 'admin';
  if (lists.staff.includes(uid)) return 'staff';
  return 'customer';
}

export function reviewerIds(env: IEnv) {
  const { admin, staff } = staffLists(env);
  return [...new Set([...admin, ...staff])].sort();
}

// Pass the inlined browser project explicitly. A server runtime variable
// alone cannot redirect a compiled bundle to a different Firebase project.
export function serverTarget(projectId: string | undefined, env: IEnv) {
  if (!projectId) throw new Error('Firebase project is not configured');
  if (env.HEA_RUNTIME_PROJECT || projectId === stagingProject) {
    if (
      projectId !== stagingProject ||
      env.HEA_RUNTIME_PROJECT !== stagingProject
    )
      throw new Error('Firebase build and runtime disagree');
    assertStaging(env);
    return { projectId, mode: 'staging' } as const;
  }
  const auth = env.FIREBASE_AUTH_EMULATOR_HOST;
  const firestore = env.FIRESTORE_EMULATOR_HOST;
  if (auth || firestore || projectId.startsWith('demo-')) {
    if (
      projectId !== demoProject ||
      auth !== '127.0.0.1:9099' ||
      firestore !== '127.0.0.1:8180'
    ) {
      throw new Error('Expected the isolated local emulator pair');
    }
    return { projectId, mode: 'emulator' } as const;
  }
  return { projectId, mode: 'legacy' } as const;
}
