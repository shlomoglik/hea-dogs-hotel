import { readFileSync } from 'node:fs';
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
  expect(doc.on).toHaveProperty('pull_request');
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
  expect(raw).toContain('Refusing to upload artifact containing credential material');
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
  expect(raw).toContain('PRODUCTION_DEPLOY_ENABLED');
  expect(raw).toContain('PRODUCTION_READINESS_APPROVED');
  expect(raw).toContain('apphosting.production.yaml');
  expect(raw).toContain("mode:\\s*'production'");
  expect(raw).toContain('verify-deploy.ts preflight');
  expect(raw).toContain('hea-production-deployer@');
  expect(raw).not.toContain('hea-staging-deployer');
  expect(raw).not.toContain('--git-branch');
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
    expect(block).not.toContain('datastore.entities.');
    expect(block).not.toContain('firebaseauth.');
    expect(block).not.toContain('storage.objects.');
  }
  expect(doc).toContain('datastore.fields.list');
  expect(doc).toContain("expression=resource.name == '${STAGING_REPO_LINK}'");
  expect(doc).toContain("expression=resource.name == '${PROD_REPO_LINK}'");
});
