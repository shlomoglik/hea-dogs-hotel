import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';

interface WorkflowStep {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
}

interface WorkflowJob {
  environment?: string | { name: string };
  permissions?: Record<string, string>;
  needs?: string | string[];
  steps?: WorkflowStep[];
  env?: Record<string, string>;
}

interface WorkflowDoc {
  name: string;
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
  concurrency?: { group: string; 'cancel-in-progress': boolean };
  jobs: Record<string, WorkflowJob>;
}

function loadWorkflow(file: string): { raw: string; doc: WorkflowDoc } {
  const raw = readFileSync('.github/workflows/' + file, 'utf8');
  return { raw, doc: parse(raw) as WorkflowDoc };
}

const workflows = ['boarding.yml', 'deploy-staging.yml', 'deploy-production.yml'];

test('All workflows pin external actions to 40-char SHAs, forbid unsafe triggers/auth and scope firebase deploy', () => {
  for (const file of workflows) {
    const { raw, doc } = loadWorkflow(file);
    expect(doc.on).not.toHaveProperty('pull_request_target');
    expect(raw).not.toContain('pull_request_target');
    expect(raw).not.toContain('FIREBASE_TOKEN');
    expect(raw).not.toContain('FIREBASE_ADMIN_PRIVATE_KEY');
    expect(doc.permissions).toEqual({ contents: 'read' });

    for (const job of Object.values(doc.jobs)) {
      const hasCloudAuth = job.permissions?.['id-token'] === 'write';
      let authStepIndex = -1;
      let installStepIndex = -1;

      (job.steps ?? []).forEach((step, idx) => {
        if (step.uses) {
          expect(step.uses).toMatch(
            /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+@[0-9a-f]{40}$/,
          );
          if (hasCloudAuth) {
            expect(step.uses).not.toContain('actions/cache');
          }
          if (step.uses.startsWith('google-github-actions/auth@')) {
            authStepIndex = idx;
            expect(step.with?.cleanup_credentials).toBe(true);
          }
        }
        if (step.run && step.run.includes('yarn@1.22.22 install')) {
          installStepIndex = idx;
          if (hasCloudAuth) {
            expect(step.run).toContain('--ignore-scripts');
          }
        }
        if (step.run && /firebase\s+deploy\b/.test(step.run)) {
          expect(step.run).toContain('--only ');
          expect(step.run).toContain('--project ');
          if (step.run.includes('firestore:indexes')) {
            expect(step.run).not.toContain('--force');
          }
        }
      });

      if (hasCloudAuth && authStepIndex !== -1 && installStepIndex !== -1) {
        expect(installStepIndex).toBeLessThan(authStepIndex);
      }
    }
  }
});

test('boarding.yml runs on pull_request and push to master without cloud credentials', () => {
  const { raw, doc } = loadWorkflow('boarding.yml');
  expect(doc.on.pull_request).toEqual({
    types: ['opened', 'synchronize', 'reopened'],
  });
  expect(doc.on).toHaveProperty('push');
  expect((doc.on.push as { branches: string[] }).branches).toEqual(['master']);
  expect(raw).not.toContain('id-token');
  expect(raw).not.toContain('google-github-actions/auth');
  expect(doc.jobs['local-emulators']).toBeDefined();
});

test('deploy-staging.yml enforces actions:read isolation, stale/rollback guards, fail-closed preflight and rollback artifact preservation', () => {
  const { raw, doc } = loadWorkflow('deploy-staging.yml');
  expect(doc.on).toHaveProperty('workflow_run');
  expect(doc.on).toHaveProperty('workflow_dispatch');
  expect(doc.concurrency).toEqual({
    group: 'deploy-staging',
    'cancel-in-progress': false,
  });

  const validate = doc.jobs.validate;
  const deploy = doc.jobs['deploy-staging'];
  expect(validate.permissions).toEqual({ contents: 'read', actions: 'read' });
  expect(validate.environment).toBeUndefined();
  expect(deploy.needs).toEqual(['validate']);
  expect(deploy.environment).toBe('staging');
  expect(deploy.permissions).toEqual({ contents: 'read', 'id-token': 'write' });

  expect(raw).toContain('hea-dogs-hotel-staging');
  expect(raw).toContain(
    'hea-staging-deployer@hea-dogs-hotel-staging.iam.gserviceaccount.com',
  );
  expect(raw).toContain('STAGING_DEPLOY_ENABLED');
  expect(raw).toContain('dry_run_auth_check');
  expect(raw).toContain("steps.gate.outputs.mutate == 'true'");
  expect(raw).toContain('allow_historical_rollback');
  expect(raw).toContain('rollback_reason');
  expect(raw).toContain('verify-deploy.ts preflight');
  expect(raw).toContain('--only firestore:rules');
  expect(raw).toContain('--only firestore:indexes');
  expect(raw).toContain('--git-commit "$TARGET_SHA"');
  expect(raw).not.toContain('--git-branch');

  const preDeployUpload = (deploy.steps ?? []).find(
    (s) => s.with?.name?.toString().startsWith('staging-pre-deploy-'),
  );
  const evidenceUpload = (deploy.steps ?? []).find(
    (s) => s.with?.name?.toString().startsWith('staging-release-evidence-'),
  );
  expect(preDeployUpload?.if).toContain('always()');
  expect(evidenceUpload?.if).toContain('success()');
  expect(raw).toContain('node scripts/cicd/evidence.mjs scan-artifacts');
});

test('deploy-production.yml enforces actions:read isolation, reviewer gate, readiness checks and separate Production identity', () => {
  const { raw, doc } = loadWorkflow('deploy-production.yml');
  expect(Object.keys(doc.on)).toEqual(['workflow_dispatch']);
  expect(doc.concurrency).toEqual({
    group: 'deploy-production',
    'cancel-in-progress': false,
  });

  const verify = doc.jobs['verify-candidate'];
  const promote = doc.jobs['promote-production'];
  expect(verify.environment).toBeUndefined();
  expect(verify.permissions).toEqual({ contents: 'read', actions: 'read' });
  expect(promote.needs).toEqual(['verify-candidate']);
  expect(promote.environment).toBe('production');
  expect(promote.permissions).toEqual({
    contents: 'read',
    'id-token': 'write',
  });

  expect(raw).toContain('staging-release-evidence-');
  expect(raw).toContain('repository.id == 888471015');
  expect(raw).toContain('head_repository.id == 888471015');
  expect(raw).toContain('head_branch == "master"');
  expect(raw).toContain('gh run download');
  expect(raw).toContain('node scripts/cicd/evidence.mjs validate-staging');
  expect(raw).toContain('PRODUCTION_DEPLOY_ENABLED');
  expect(raw).toContain('PRODUCTION_READINESS_APPROVED');
  expect(raw).toContain('apphosting.production.yaml');
  expect(raw).toContain("mode:\\s*'production'");
  expect(raw).toContain('verify-deploy.ts preflight');
  expect(raw).toContain('hea-production-deployer@');
  expect(raw).not.toContain('hea-staging-deployer');
  expect(raw).not.toContain('--git-branch');

  const scanStep = (promote.steps ?? []).find(
    (s) => (s as { id?: string }).id === 'scan-artifacts',
  );
  expect(scanStep).toBeDefined();
  for (const upload of (promote.steps ?? []).filter((s) =>
    s.uses?.startsWith('actions/upload-artifact@'),
  )) {
    expect(upload.if).toContain("steps.scan-artifacts.outcome == 'success'");
  }
});

test('deploy-staging.yml gates every artifact upload (including always rollback snapshot) on scan-artifacts success', () => {
  const { doc } = loadWorkflow('deploy-staging.yml');
  const deploy = doc.jobs['deploy-staging'];
  const scanStep = (deploy.steps ?? []).find(
    (s) => (s as { id?: string }).id === 'scan-artifacts',
  );
  expect(scanStep).toBeDefined();
  const uploads = (deploy.steps ?? []).filter((s) =>
    s.uses?.startsWith('actions/upload-artifact@'),
  );
  expect(uploads.length).toBe(2);
  for (const upload of uploads) {
    expect(upload.if).toContain("steps.scan-artifacts.outcome == 'success'");
  }
});

test('docs/cicd.md WIF bootstrap uses workflow_ref, event_name, immutable IDs and least-privilege scoped IAM', () => {
  const doc = readFileSync('docs/cicd.md', 'utf8');
  expect(doc).toContain("assertion.repository_id == '888471015'");
  expect(doc).toContain("assertion.repository_owner_id == '35706795'");
  expect(doc).toContain("assertion.ref == 'refs/heads/master'");
  expect(doc).toContain(
    "assertion.workflow_ref == 'shlomoglik/hea-dogs-hotel/.github/workflows/deploy-staging.yml@refs/heads/master'",
  );
  expect(doc).toContain(
    "assertion.event_name in ['workflow_run', 'workflow_dispatch']",
  );
  expect(doc).toContain(
    "assertion.workflow_ref == 'shlomoglik/hea-dogs-hotel/.github/workflows/deploy-production.yml@refs/heads/master'",
  );
  expect(doc).toContain("assertion.event_name == 'workflow_dispatch'");
  expect(doc).not.toContain('assertion.job_workflow_ref');

  // Least-privilege IAM assertions on actual --permissions blocks
  const permissionBlocks = [...doc.matchAll(/--permissions="([^"]+)"/g)].map(
    (m) => m[1],
  );
  expect(permissionBlocks.length).toBeGreaterThanOrEqual(4);
  for (const block of permissionBlocks) {
    expect(block).not.toContain('datastore.indexes.delete');
    expect(block).not.toContain('firebaserules.rulesets.delete');
    expect(block).not.toContain('datastore.entities.');
    expect(block).not.toContain('firebaseauth.');
    expect(block).not.toContain('storage.objects.');
  }
  expect(doc).toContain('resourcemanager.projects.get');
  expect(doc).toContain('firebaserules.rulesets.test');
  expect(doc).toContain('firebaserules.releases.list');
  expect(doc).toContain('datastore.schemas.list');
  expect(doc).toContain("expression=resource.name == '${STAGING_REPO_LINK}'");
  expect(doc).toContain("expression=resource.name == '${PROD_REPO_LINK}'");
});

test('scripts/cicd/evidence.mjs validates Staging release evidence contents and rejects tampered payloads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hea-evidence-'));
  const sha = 'a'.repeat(40);
  const valid = {
    environment: 'staging',
    projectId: 'hea-dogs-hotel-staging',
    projectNumber: '123456789012',
    commitSha: sha,
    verifiedAt: '2026-12-21T19:00:00.000Z',
    firestoreRuleset: 'projects/hea-dogs-hotel-staging/rulesets/rs-1',
    indexSummary: {
      declaredCount: 0,
      remoteCount: 0,
      readyCount: 0,
      nonReadyCount: 0,
    },
    appHosting: {
      backendId: 'hea-staging',
      location: 'us-central1',
      environment: 'staging',
      repositoryUri: 'https://github.com/shlomoglik/hea-dogs-hotel.git',
      activeBuild:
        'projects/hea-dogs-hotel-staging/locations/us-central1/backends/hea-staging/builds/b1',
      rolloutName:
        'projects/hea-dogs-hotel-staging/locations/us-central1/backends/hea-staging/rollouts/b1',
      rolloutState: 'SUCCEEDED',
      commitHash: sha,
      trafficPercent: 100,
      autoRolloutDisabled: true,
    },
  };

  try {
    const file = join(dir, 'evidence.json');
    writeFileSync(file, JSON.stringify(valid), 'utf8');
    const ok = spawnSync(
      process.execPath,
      ['scripts/cicd/evidence.mjs', 'validate-staging', '--sha', sha, '--file', file],
      { encoding: 'utf8' },
    );
    expect(ok.status).toBe(0);

    const badPayloads = [
      { ...valid, environment: 'production' },
      { ...valid, projectId: 'other-project' },
      { ...valid, commitSha: 'b'.repeat(40) },
      { ...valid, indexSummary: { ...valid.indexSummary, nonReadyCount: 1 } },
      { ...valid, appHosting: { ...valid.appHosting, rolloutState: 'FAILED' } },
      { ...valid, appHosting: { ...valid.appHosting, trafficPercent: 50 } },
      { ...valid, appHosting: { ...valid.appHosting, commitHash: 'b'.repeat(40) } },
      { ...valid, appHosting: { ...valid.appHosting, autoRolloutDisabled: false } },
    ];
    for (const payload of badPayloads) {
      writeFileSync(file, JSON.stringify(payload), 'utf8');
      const res = spawnSync(
        process.execPath,
        ['scripts/cicd/evidence.mjs', 'validate-staging', '--sha', sha, '--file', file],
        { encoding: 'utf8' },
      );
      expect(res.status).not.toBe(0);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('deploy-staging.yml and deploy-production.yml relocate google-github-actions/auth gha-creds-*.json outside workspace and clean up with always()', () => {
  expect(readFileSync('.gitignore', 'utf8')).toContain('gha-creds-*.json');
  for (const [file, jobName] of [
    ['deploy-staging.yml', 'deploy-staging'],
    ['deploy-production.yml', 'promote-production'],
  ] as const) {
    const { doc } = loadWorkflow(file);
    const steps = doc.jobs[jobName].steps ?? [];
    const authIdx = steps.findIndex((s) =>
      s.uses?.startsWith('google-github-actions/auth@'),
    );
    expect(authIdx).toBeGreaterThan(-1);
    const relocate = steps[authIdx + 1];
    expect(relocate.name).toContain('Relocate temporary WIF credentials');
    expect(relocate.run).toContain('RUNNER_TEMP/hea-gcp-auth');
    expect(relocate.run).toContain('GOOGLE_APPLICATION_CREDENTIALS=$CRED_FILE');
    expect(relocate.run).toContain(
      'CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE=$CRED_FILE',
    );
    expect(relocate.run).toContain('GOOGLE_GHA_CREDS_PATH=$CRED_FILE');

    const cleanup = steps[steps.length - 1];
    expect(cleanup.name).toContain('Clean up temporary WIF credentials');
    expect(cleanup.if).toBe('always()');
    expect(cleanup.run).toContain('hea-gcp-auth');
    expect(cleanup.run).toContain('gha-creds-*.json');
  }
});

test('scripts/cicd/evidence.mjs reproduces google-github-actions/auth gha-creds-*.json lifecycle and rejects leaks or stray files', () => {
  const root = mkdtempSync(join(tmpdir(), 'hea-scan-'));
  const workspace = join(root, 'workspace');
  const runnerTemp = join(root, 'runner-temp');
  mkdirSync(workspace, { recursive: true });
  mkdirSync(runnerTemp, { recursive: true });
  try {
    const clean = join(workspace, 'staging-release-evidence.json');
    writeFileSync(
      clean,
      JSON.stringify({ projectId: 'hea-dogs-hotel-staging' }),
      'utf8',
    );

    // 1. Reproduce google-github-actions/auth default: gha-creds-*.json inside GITHUB_WORKSPACE
    const ghaCreds = join(workspace, 'gha-creds-9f8e7d6c5b4a.json');
    writeFileSync(ghaCreds, '{"type":"external_account"}', 'utf8');
    expect(
      spawnSync(
        process.execPath,
        ['scripts/cicd/evidence.mjs', 'scan-artifacts', clean],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            GITHUB_WORKSPACE: workspace,
            GOOGLE_APPLICATION_CREDENTIALS: ghaCreds,
          },
        },
      ).status,
    ).not.toBe(0);

    // 2. Relocate outside GITHUB_WORKSPACE into RUNNER_TEMP/hea-gcp-auth/wif-creds.json -> scan passes
    const relocatedDir = join(runnerTemp, 'hea-gcp-auth');
    const relocatedFile = join(relocatedDir, 'wif-creds.json');
    mkdirSync(relocatedDir, { recursive: true });
    renameSync(ghaCreds, relocatedFile);
    expect(
      spawnSync(
        process.execPath,
        ['scripts/cicd/evidence.mjs', 'scan-artifacts', clean],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            GITHUB_WORKSPACE: workspace,
            GOOGLE_APPLICATION_CREDENTIALS: relocatedFile,
          },
        },
      ).status,
    ).toBe(0);

    // 3. Stray gha-creds-*.json left behind in workspace must still fail scan even if env var moved
    writeFileSync(ghaCreds, '{"type":"external_account"}', 'utf8');
    expect(
      spawnSync(
        process.execPath,
        ['scripts/cicd/evidence.mjs', 'scan-artifacts', clean],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            GITHUB_WORKSPACE: workspace,
            GOOGLE_APPLICATION_CREDENTIALS: relocatedFile,
          },
        },
      ).status,
    ).not.toBe(0);
    rmSync(ghaCreds);

    // 4. Credential material inside artifact must fail scan
    for (const leak of [
      '{"type":"external_account"}',
      '{"private_key":"synthetic"}',
      '{"access_token":"synthetic"}',
      '{"header":"Bearer ya29.synthetic"}',
    ]) {
      const dirty = join(workspace, 'dirty.json');
      writeFileSync(dirty, leak, 'utf8');
      expect(
        spawnSync(
          process.execPath,
          ['scripts/cicd/evidence.mjs', 'scan-artifacts', dirty],
          {
            encoding: 'utf8',
            env: {
              ...process.env,
              GITHUB_WORKSPACE: workspace,
              GOOGLE_APPLICATION_CREDENTIALS: relocatedFile,
            },
          },
        ).status,
      ).not.toBe(0);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Staging requires current runtime guard and snapshot before every mutation, including rollback', () => {
  const { doc } = loadWorkflow('deploy-staging.yml');
  const steps = doc.jobs['deploy-staging'].steps ?? [];
  const index = (part: string) => {
    const position = steps.findIndex((step) => step.run?.includes(part));
    expect(position).toBeGreaterThanOrEqual(0);
    return position;
  };
  const checkout = steps[index('git checkout --detach')].run!;
  expect(checkout).toMatch(
    /git show "\$LATEST_MASTER:scripts\/cicd\/staging-runtime.mjs" > "\$RUNNER_TEMP\/staging-runtime.mjs"[\s\S]*git checkout --detach "\$TARGET_SHA"/,
  );
  const runtime = index('node "$RUNNER_TEMP/staging-runtime.mjs"');
  expect(steps[runtime]).toMatchObject({
    id: 'runtime',
    if: "steps.gate.outputs.proceed == 'true'",
    env: { WIF_ACCESS_TOKEN: '${{ steps.staging-auth.outputs.access_token }}' },
  });
  expect(steps.slice(0, runtime)).toContainEqual(
    expect.objectContaining({
      id: 'staging-auth',
      with: expect.objectContaining({
        service_account: '${{ vars.GCP_DEPLOYER_SA }}',
        token_format: 'access_token',
      }),
    }),
  );
  const snapshot = index('verify-deploy.ts preflight');
  expect(runtime).toBeLessThan(snapshot);
  const mutations = steps.filter((s) =>
    /firebase (deploy|apphosting:rollouts:create)/.test(s.run ?? ''),
  );
  expect(mutations).toHaveLength(4);
  for (const step of mutations) {
    expect(steps.indexOf(step)).toBeGreaterThan(snapshot);
    expect(step.if).toMatch(
      /^steps.gate.outputs.mutate == 'true' && steps.runtime.outcome == 'success' && steps.preflight.outcome == 'success'(?: &&|$)/,
    );
    expect(step.if).not.toMatch(/\|\||always\(/);
  }
  expect(index('--only firestore:indexes')).toBeLessThan(
    index('--skip-apphosting'),
  );
  expect(index('--skip-apphosting')).toBeLessThan(
    index('apphosting:rollouts:create'),
  );
  expect(index('apphosting:rollouts:create')).toBeLessThan(
    index('--out .local/staging-release-evidence.json'),
  );
});

const project = 'hea-dogs-hotel-staging';
const account =
  'firebase-app-hosting-compute@' + project + '.iam.gserviceaccount.com';
const backend = {
  name: 'projects/' + project + '/locations/us-central1/backends/hea-staging',
  environment: 'staging',
  serviceAccount: account,
};
const grant = { permissions: ['iam.serviceAccounts.actAs'] };

function checkRuntime(metadata: object, result: unknown, overrides = {}) {
  // Preload a synthetic transport in the actual workflow CLI. No ambient credentials.
  const stub = `
    import assert from 'node:assert/strict';
    const result = ${JSON.stringify(result)};
    globalThis.fetch = async (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer synthetic-secret');
      assert.equal(options.headers['x-goog-user-project'], '${project}');
      assert.equal(options.redirect, 'error');
      if (options.method === 'GET') {
        assert.equal(url, 'https://firebaseapphosting.googleapis.com/v1beta/${backend.name}');
        return Response.json(${JSON.stringify(metadata)});
      }
      console.log('IAM probe');
      assert.equal(options.method, 'POST');
      assert.equal(url, 'https://iam.googleapis.com/v1/projects/${project}/serviceAccounts/${account}:testIamPermissions');
      assert.deepEqual(JSON.parse(options.body), ${JSON.stringify(grant)});
      if (result === 'timeout') throw new Error('synthetic-secret');
      if (result === 'invalid') return new Response('synthetic-secret');
      if (result === 'denied') return new Response('synthetic-secret', {status: 403});
      return Response.json(result);
    };
  `;
  const run = spawnSync(
    process.execPath,
    [
      '--import',
      'data:text/javascript,' + encodeURIComponent(stub),
      'scripts/cicd/staging-runtime.mjs',
    ],
    {
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        GITHUB_ACTIONS: 'true',
        EXPECTED_PROJECT: project,
        EXPECTED_BACKEND: 'hea-staging',
        STAGING_APPHOSTING_LOCATION: 'us-central1',
        GCP_DEPLOYER_SA:
          'hea-staging-deployer@' + project + '.iam.gserviceaccount.com',
        WIF_ACCESS_TOKEN: 'synthetic-secret',
        ...overrides,
      },
    },
  );
  expect(run.stdout + run.stderr).not.toContain('synthetic-secret');
  return run;
}

test('runtime CLI accepts only explicit actAs on the exact backend account', () => {
  for (const serviceAccount of [
    account,
    'projects/' + project + '/serviceAccounts/' + account,
  ]) {
    const run = checkRuntime({ ...backend, serviceAccount }, grant);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('IAM probe');
  }
  for (const response of [
    {},
    { permissions: [] },
    { permissions: ['iam.serviceAccounts.get'] },
    { permissions: 'iam.serviceAccounts.actAs' },
    'timeout',
    'invalid',
    'denied',
  ]) {
    const run = checkRuntime(backend, response);
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('IAM probe');
    expect(run.stderr).toContain('iam.serviceAccounts.actAs unconfirmed');
  }
});

test('wrong Staging identity or target stops before even testing IAM', () => {
  for (const run of [
    checkRuntime(backend, grant, { GCP_DEPLOYER_SA: account }),
    checkRuntime(backend, grant, { WIF_ACCESS_TOKEN: '' }),
    ...[
      { name: backend.name.replace(project, 'another-project') },
      { name: backend.name.replace('us-central1', 'us-east4') },
      { name: backend.name + '-other' },
      { environment: 'production' },
      { serviceAccount: undefined },
      { serviceAccount: 'projects/other/serviceAccounts/' + account },
      { serviceAccount: account.replace(project, 'another-project') },
    ].map((change) => checkRuntime({ ...backend, ...change }, grant)),
  ]) {
    expect(run.status).toBe(1);
    expect(run.stdout).not.toContain('IAM probe');
    expect(run.stderr).toContain('iam.serviceAccounts.actAs unconfirmed');
  }
});
