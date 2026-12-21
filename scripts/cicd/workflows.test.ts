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

test('All workflows pin external actions to 40-char commit SHAs and forbid unsafe auth or triggers', () => {
  for (const file of workflows) {
    const { raw, doc } = loadWorkflow(file);
    expect(doc.on).not.toHaveProperty('pull_request_target');
    expect(raw).not.toContain('pull_request_target');
    expect(raw).not.toContain('FIREBASE_TOKEN');
    expect(raw).not.toContain('FIREBASE_ADMIN_PRIVATE_KEY');
    expect(doc.permissions).toEqual({ contents: 'read' });

    for (const job of Object.values(doc.jobs)) {
      for (const step of job.steps ?? []) {
        if (step.uses) {
          expect(step.uses).toMatch(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+@[0-9a-f]{40}$/);
        }
        if (step.run && /firebase\s+deploy\b/.test(step.run)) {
          expect(step.run).toContain('--only ');
          expect(step.run).toContain('--project ');
        }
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

test('deploy-staging.yml enforces exact SHA, CI pass, staging isolation, concurrency and safe gate', () => {
  const { raw, doc } = loadWorkflow('deploy-staging.yml');
  expect(doc.on).toHaveProperty('workflow_run');
  expect(doc.on).toHaveProperty('workflow_dispatch');
  expect(doc.concurrency).toEqual({
    group: 'deploy-staging',
    'cancel-in-progress': false,
  });

  const validate = doc.jobs.validate;
  const deploy = doc.jobs['deploy-staging'];
  expect(validate.permissions).toBeUndefined();
  expect(validate.environment).toBeUndefined();
  expect(deploy.needs).toEqual(['validate']);
  expect(deploy.environment).toBe('staging');
  expect(deploy.permissions).toEqual({ contents: 'read', 'id-token': 'write' });

  expect(raw).toContain('hea-dogs-hotel-staging');
  expect(raw).toContain('hea-staging-deployer@hea-dogs-hotel-staging.iam.gserviceaccount.com');
  expect(raw).toContain('STAGING_DEPLOY_ENABLED');
  expect(raw).toContain('--only firestore:rules');
  expect(raw).toContain('--only firestore:indexes');
  expect(raw).toContain('--git-commit "$TARGET_SHA"');
  expect(raw).not.toContain('--git-branch');
  expect(raw).toContain('staging-release-evidence-');
});

test('deploy-production.yml requires manual dispatch, Staging evidence before approval, separate identity and blocked gate', () => {
  const { raw, doc } = loadWorkflow('deploy-production.yml');
  expect(Object.keys(doc.on)).toEqual(['workflow_dispatch']);
  expect(doc.concurrency).toEqual({
    group: 'deploy-production',
    'cancel-in-progress': false,
  });

  const verify = doc.jobs['verify-candidate'];
  const promote = doc.jobs['promote-production'];
  expect(verify.environment).toBeUndefined();
  expect(verify.permissions).toBeUndefined();
  expect(promote.needs).toEqual(['verify-candidate']);
  expect(promote.environment).toBe('production');
  expect(promote.permissions).toEqual({
    contents: 'read',
    'id-token': 'write',
  });

  expect(raw).toContain('staging-release-evidence-');
  expect(raw).toContain('apphosting.production.yaml');
  expect(raw).toContain('PRODUCTION_DEPLOY_ENABLED');
  expect(raw).toContain('hea-production-deployer@');
  expect(raw).not.toContain('hea-staging-deployer');
  expect(raw).not.toContain('--git-branch');
});
