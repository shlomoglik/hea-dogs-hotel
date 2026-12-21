import { z } from 'zod';
import {
  stagingProject as project,
  stagingWebConfig,
  stagingImageBucket,
} from '../../src/lib/firebase/target';

const resource = 'projects/' + project;
const firebase = 'https://firebase.googleapis.com/v1beta1/' + resource;
const rules = 'https://firebaserules.googleapis.com/v1/';
const app = z.object({
  appId: z.string().regex(/^1:\d+:web:[a-zA-Z0-9]+$/),
  projectId: z.literal(project),
  state: z.literal('ACTIVE'),
});

export class StagingError extends Error {}

// Accept only user ADC or its short-lived delegation to this Staging project.
// Do not pass arbitrary credential types, signing keys or token URLs to the SDK.
const keyless = z.object({
  private_key: z.never().optional(),
  privateKey: z.never().optional(),
  quota_project_id: z.literal(project).optional(),
  universe_domain: z.literal('googleapis.com').optional(),
});
const user = keyless.extend({ type: z.literal('authorized_user') });
const impersonated = keyless.extend({
  type: z.literal('impersonated_service_account'),
  source_credentials: user,
  service_account_impersonation_url: z.string().refine((value) => {
    const prefix =
      'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/';
    return (
      value.startsWith(prefix) &&
      /^[a-z0-9-]+(@|%40)hea-dogs-hotel-staging\.iam\.gserviceaccount\.com:generateAccessToken$/.test(
        value.slice(prefix.length),
      )
    );
  }),
});

export function assertLocalAdc(json: string) {
  try {
    if (z.union([user, impersonated]).safeParse(JSON.parse(json)).success)
      return;
  } catch {
    // Invalid JSON can include private input in the parser error.
  }
  throw new StagingError(
    'Expected keyless Staging ADC. Follow docs/staging.md to sign in again.',
  );
}

type IRead = (url: string, label: string) => Promise<unknown>;

// Ignore indentation and explanatory comment lines. Do not accept additional
// files, conditions or grants as equivalent to the checked-in rules.
export function canonicalRules(source: string) {
  return source.replace(/^\s*\/\/[^\n]*/gm, '').replace(/\s/g, '');
}

async function verifyRules(read: IRead, localRules: string, storage = false) {
  const label = storage ? 'Storage' : 'Firestore';
  const releaseName = storage
    ? 'firebase.storage/' + stagingImageBucket
    : 'cloud.firestore';
  const release = await read(
    rules + resource + '/releases/' + releaseName,
    label + ' rules release',
  );
  const parsed = z.object({ rulesetName: z.string() }).safeParse(release);
  const prefix = resource + '/rulesets/';
  if (
    !parsed.success ||
    !parsed.data.rulesetName.startsWith(prefix) ||
    !/^[a-zA-Z0-9_-]+$/.test(parsed.data.rulesetName.slice(prefix.length))
  )
    throw new StagingError(
      'Unexpected ' + label + ' rules reference. Stop for owner review.',
    );
  const deployed = await read(
    rules + parsed.data.rulesetName,
    label + ' ruleset',
  );
  const files = z
    .object({
      source: z.object({ files: z.tuple([z.object({ content: z.string() })]) }),
    })
    .safeParse(deployed);
  if (
    !files.success ||
    canonicalRules(files.data.source.files[0].content) !==
      canonicalRules(localRules)
  )
    throw new StagingError(
      'Published ' +
        label +
        ' rules differ from the checked-in rules. Stop for owner review.',
    );
}

// Metadata only. All destinations are fixed here. Never follow a URL returned
// by a service or query Auth users or Firestore documents.
export async function checkStaging(
  read: IRead,
  localRules: string,
  selectedId?: string,
  features: { origin?: string; storageRules?: string } = {},
) {
  const details = await read(firebase, 'Firebase project');
  const active = z
    .object({
      projectId: z.literal(project),
      state: z.literal('ACTIVE'),
      projectNumber: z.string().regex(/^\d+$/),
    })
    .safeParse(details);
  if (!active.success)
    throw new StagingError(
      'The active Firebase project must be ' + project + '.',
    );

  const list = z
    .object({
      apps: z.array(app).default([]),
      nextPageToken: z.string().optional(),
    })
    .safeParse(await read(firebase + '/webApps?pageSize=100', 'Web Apps'));
  if (!list.success || list.data.nextPageToken)
    throw new StagingError(
      'Could not verify the complete Staging Web App list.',
    );
  const apps = list.data.apps;
  if (!apps.length)
    throw new StagingError(
      'No active Staging Web App. Check the project before registering one.',
    );
  const match = selectedId
    ? apps.find((a) => a.appId === selectedId)
    : apps.length === 1
      ? apps[0]
      : undefined;
  if (!match || match.appId.split(':')[1] !== active.data.projectNumber)
    throw new StagingError(
      'Select one verified Web App with HEA_STAGING_WEB_APP_ID.',
    );
  const raw = await read(
    firebase + '/webApps/' + encodeURIComponent(match.appId) + '/config',
    'Web App config',
  );
  let web;
  try {
    web = stagingWebConfig(JSON.stringify(raw));
  } catch {
    throw new StagingError(
      'Staging Web App configuration is incomplete or mismatched.',
    );
  }
  if (web.NEXT_PUBLIC_FIREBASE_APP_ID !== match.appId)
    throw new StagingError('Staging Web App identity changed.');

  const auth = z
    .object({
      signIn: z.object({
        email: z.object({
          enabled: z.literal(true),
          passwordRequired: features.origin
            ? z.literal(false)
            : z.boolean().optional(),
        }),
        ...(features.origin ? { allowDuplicateEmails: z.literal(false) } : {}),
      }),
      authorizedDomains: z.array(z.string()).default([]),
    })
    .safeParse(
      await read(
        'https://identitytoolkit.googleapis.com/admin/v2/' +
          resource +
          '/config?fields=signIn(email(enabled,passwordRequired),allowDuplicateEmails),authorizedDomains',
        'Authentication settings',
      ),
    );
  if (!auth.success)
    throw new StagingError(
      features.origin
        ? 'Verify Staging email-link sign-in and one account per email.'
        : 'In Staging, verify Email/Password authentication is enabled.',
    );

  if (features.origin) {
    if (
      !auth.data.authorizedDomains.includes(new URL(features.origin).hostname)
    )
      throw new StagingError(
        'Staging App Hosting sign-in domain is not authorized.',
      );
    const google = z
      .object({ enabled: z.literal(true) })
      .safeParse(
        await read(
          'https://identitytoolkit.googleapis.com/admin/v2/' +
            resource +
            '/defaultSupportedIdpConfigs/google.com?fields=enabled',
          'Google provider',
        ),
      );
    if (!google.success)
      throw new StagingError('Staging Google provider is not enabled.');
  }

  if (features.storageRules !== undefined) {
    const bucket = z
      .object({
        name: z.literal(stagingImageBucket),
        projectNumber: z.literal(active.data.projectNumber),
        location: z.string().min(1),
        storageClass: z.string().min(1),
        iamConfiguration: z.object({
          publicAccessPrevention: z.literal('enforced'),
          uniformBucketLevelAccess: z.object({ enabled: z.literal(true) }),
        }),
      })
      .safeParse(
        await read(
          'https://storage.googleapis.com/storage/v1/b/' +
            stagingImageBucket +
            '?fields=name,projectNumber,location,storageClass,iamConfiguration(publicAccessPrevention,uniformBucketLevelAccess(enabled))',
          'Private Storage bucket',
        ),
      );
    if (!bucket.success)
      throw new StagingError(
        'Staging bucket metadata or access controls are unverified.',
      );
    await verifyRules(read, features.storageRules, true);
  }

  const db = resource + '/databases/(default)';
  const database = z
    .object({ name: z.literal(db), type: z.literal('FIRESTORE_NATIVE') })
    .safeParse(
      await read(
        'https://firestore.googleapis.com/v1/' + db,
        'Default Firestore database',
      ),
    );
  if (!database.success)
    throw new StagingError(
      'Expected the Staging (default) Firestore Native database.',
    );
  await verifyRules(read, localRules);
  return { web, localhost: auth.data.authorizedDomains.includes('localhost') };
}
