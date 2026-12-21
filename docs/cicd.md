# Secure Staging and Production CI/CD Runbook

**Current activation state:** The workflows and verification tooling in this repository implement the owner-approved target release policy, but **both Staging and Production deployments remain disabled by default** (`STAGING_DEPLOY_ENABLED` and `PRODUCTION_DEPLOY_ENABLED` are unset). No cloud deployment, IAM grant, billing change, live rule publication or Production cutover has been executed.

## 1. CI/CD Architecture

Three GitHub Actions workflows enforce strict separation between untrusted PR tests, automatic Staging releases, and owner-approved Production promotions:

1. **Continuous Integration ([`.github/workflows/boarding.yml`](../.github/workflows/boarding.yml))**
   - Runs on `pull_request` and `push` to `master`.
   - Uses `permissions: { contents: read }` with zero cloud credentials and never uses `pull_request_target`.
   - Verifies the exact checked-out commit SHA (`git rev-parse HEAD`) with Node 22 (`.nvmrc`), Yarn Classic `1.22.22`, and Java 21.
   - Runs `type-check`, `lint`, `npm test -- --runInBand`, `migration:dry-run`, `build`, offline Staging checks (default and `HEA_TEST_STAGING_FEATURES=1`), `build:demo`, and `test:emulator`.
2. **Automatic Staging Deployment ([`.github/workflows/deploy-staging.yml`](../.github/workflows/deploy-staging.yml))**
   - Triggers via `workflow_run` when `Boarding checks` succeeds on a `push` to `master`, or via controlled `workflow_dispatch` with an explicit 40-character `commit_sha`.
   - `validate` job (no cloud credentials, no `id-token: write`) verifies the exact SHA is on `origin/master`, rejects stale revisions superseded by a newer `master` commit on automatic triggers, and confirms a passing `Boarding checks` push run for that exact SHA.
   - `deploy-staging` job runs in GitHub Environment `staging` with `concurrency: { group: deploy-staging, cancel-in-progress: false }` and `id-token: write`.
   - Authenticates via Workload Identity Federation (WIF) as `hea-staging-deployer@hea-dogs-hotel-staging.iam.gserviceaccount.com`.
   - Captures a pre-deployment metadata snapshot, deploys scoped Firebase resources (`--only firestore:rules`, `--only firestore:indexes`, optional `--only storage` when explicitly enabled), verifies rules and index readiness, triggers `firebase apphosting:rollouts:create hea-staging --project hea-dogs-hotel-staging --git-commit "$TARGET_SHA" --force --non-interactive`, verifies post-deployment metadata, and uploads `staging-release-evidence-<sha>`.
3. **Production Promotion ([`.github/workflows/deploy-production.yml`](../.github/workflows/deploy-production.yml))**
   - Triggers **only** via `workflow_dispatch` with an exact 40-character `commit_sha` (never on `push`, `pull_request`, or `workflow_run`).
   - `verify-candidate` job (no cloud credentials, no `environment`) verifies `commit_sha` is on `origin/master`, passed `Boarding checks` on `master`, and has an unexpired `staging-release-evidence-<sha>` artifact from a passing `Deploy Staging` run. It posts the candidate commit and CI/Staging links to the workflow summary **before** approval.
   - `promote-production` job runs in GitHub Environment `production` (requiring owner reviewer approval **before** job start and **before** any OIDC token is minted) using an isolated `hea-production-deployer` service account and separate Production WIF pool.
   - **Currently blocked by design:** The job fails closed before cloud authentication until `apphosting.production.yaml`, keyless Production runtime support in `src/lib/firebase/target.ts` and `src/lib/firebase/admin.ts`, and `PRODUCTION_DEPLOY_ENABLED=true` are independently implemented, verified and approved.

All external GitHub Actions in every workflow are pinned to verified 40-character immutable commit SHAs.

## 2. Release Lifecycle and Compatibility Order

1. **Pull Request:** `Boarding checks` validates the PR head commit in local emulators only.
2. **Merge to `master`:** `Boarding checks` runs again on the exact merged commit SHA on `master`.
3. **Staging Release:** After `Boarding checks` passes on `master`:
   - Capture pre-deploy metadata snapshot (previous Firestore/Storage ruleset names and previous active App Hosting build/commit).
   - Deploy `firestore:rules`, then `firestore:indexes` (and `storage` only when both `STAGING_STORAGE_RULES_ENABLED=true` and `deploy_storage_rules=true`).
   - Verify Firestore rules match `firestore.rules` and all indexes are `READY` before rolling out the application.
   - Trigger the existing App Hosting backend (`hea-staging`) at the exact commit SHA via `firebase apphosting:rollouts:create`.
   - Run metadata-only post-deployment verification (`scripts/cicd/verify-deploy.ts`) and upload `staging-release-evidence-<sha>`.
4. **Production Promotion:** Owner manually dispatches `Promote Production` with the exact Staging-verified `commit_sha`, reviews the pre-approval summary, approves the `production` GitHub Environment gate, and only then does Production authentication and rollout execute (once Production blockers are resolved).

### Rules, Indexes, and Phased Migration Discipline

- **Why rules/indexes deploy before App Hosting:** Current `firestore.rules` allows narrowly scoped timestamp marker reads (`customerBookingSignals/{uid}`, `staffBookingSignals/review`) while denying all private record reads, collection lists, and client writes. The Next.js server uses the Admin SDK and enforces all authorization server-side. Publishing compatible rules before app rollout prevents browser listeners from failing on a newly rolled-out build.
- **Breaking rule or schema changes:** If a future release cannot safely support the intermediate state between old app + new rules (or new app + old rules), split it into a two-step phased migration rather than relying on a single deploy.
- **Asynchronous index creation and deletion risks:** `firestore.indexes.json` currently declares zero composite indexes. When composite indexes are added in the future, Firestore builds them asynchronously; `verify-deploy.ts` checks that every index is `READY` and fails if any index is still `CREATING` or `NEEDS_REPAIR`. Removing an index from `firestore.indexes.json` can cause `firebase deploy --only firestore:indexes` to delete remote indexes—never remove an index while an older build or rollback target still queries it.

## 3. Service Account Responsibilities and Least-Privilege IAM

Keep `hea-local-dev` (existing local developer ADC account) completely separate—do **not** grant it deployment permissions or alter its configuration.

### Staging Deployer (`hea-staging-deployer@hea-dogs-hotel-staging.iam.gserviceaccount.com`)

Scope all bindings strictly to project `hea-dogs-hotel-staging` (no `roles/owner`, no `roles/editor`, no service account keys, no `FIREBASE_TOKEN`):

| Purpose | Required Permissions / Least-Privilege Role |
| --- | --- |
| WIF impersonation (on the SA itself) | `roles/iam.workloadIdentityUser` bound **only** to the Staging WIF federated principal |
| Project & Firebase metadata verification | `firebase.projects.get`, `serviceusage.services.use`, `serviceusage.services.get` (e.g. `roles/firebase.viewer` + `roles/serviceusage.serviceUsageConsumer`) |
| Firestore rules publication & verification | `firebaserules.rulesets.create`, `firebaserules.rulesets.get`, `firebaserules.releases.get`, `firebaserules.releases.update`, `firebaserules.releases.create` (`roles/firebaserules.admin` or custom role) |
| Firestore index deployment & readiness check | `datastore.databases.get`, `datastore.databases.getMetadata`, `datastore.indexes.list`, `datastore.indexes.get`, `datastore.indexes.create`, `datastore.indexes.update`, `datastore.indexes.delete` (`roles/datastore.indexAdmin` + `datastore.databases.getMetadata` via custom role) |
| App Hosting rollout trigger & verification | `firebaseapphosting.backends.get`, `firebaseapphosting.backends.list`, `firebaseapphosting.builds.create`, `firebaseapphosting.builds.get`, `firebaseapphosting.builds.list`, `firebaseapphosting.rollouts.create`, `firebaseapphosting.rollouts.get`, `firebaseapphosting.rollouts.list`, `firebaseapphosting.traffic.get`, `firebaseapphosting.operations.get` (`roles/firebaseapphosting.admin` or narrower custom role) |
| Developer Connect commit lookup (`firebase apphosting:rollouts:create`) | `developerconnect.gitRepositoryLinks.get`, `developerconnect.gitRepositoryLinks.fetchReadToken` (required by `firebase-tools` to validate `--git-commit` against the connected GitHub repo; use custom role or `roles/developerconnect.readTokenAccessor` scoped to the Staging repo link) |
| Optional Storage rules (only if bucket approved) | `storage.buckets.get` on `hea-dogs-hotel-staging.firebasestorage.app` (rules itself uses `firebaserules.*` above; do **not** grant `storage.objects.*`) |

### Production Deployer (`hea-production-deployer@<PRODUCTION_PROJECT_ID>.iam.gserviceaccount.com`)

- Created in the Production project **only** when Production activation is approved.
- Uses a **separate** Production WIF pool (`github-production`) and provider (`hea-dogs-hotel-prod`).
- Uses the same least-privilege permission set scoped exclusively to `<PRODUCTION_PROJECT_ID>`.
- Never shares WIF pools, providers, service accounts, or IAM bindings with Staging or `hea-local-dev`.

## 4. Keyless Authentication Setup (Workload Identity Federation)

### Required Google Cloud APIs (per target project)

- `iam.googleapis.com`
- `iamcredentials.googleapis.com`
- `sts.googleapis.com`
- `serviceusage.googleapis.com`
- `firebase.googleapis.com`
- `firebaserules.googleapis.com`
- `firestore.googleapis.com`
- `firebaseapphosting.googleapis.com`
- `developerconnect.googleapis.com`

### Immutable Trust Policy Constraints

Both Staging and Production OIDC providers lock authentication to immutable GitHub IDs and exact workflow/branch/environment claims:

- Repository ID: `888471015` (`shlomoglik/hea-dogs-hotel`)
- Repository Owner ID: `35706795` (`shlomoglik`)
- Git Ref: `refs/heads/master`
- Staging Environment: `staging`
- Staging Workflow Ref: `shlomoglik/hea-dogs-hotel/.github/workflows/deploy-staging.yml@refs/heads/master`
- Production Environment: `production`
- Production Workflow Ref: `shlomoglik/hea-dogs-hotel/.github/workflows/deploy-production.yml@refs/heads/master`

Forks, pull requests, other branches, other workflows, and other environments are rejected by Google STS before any token is exchanged.

### Copyable Owner-Only Bootstrap Commands — Staging

Run privately as an authorized project owner. Review each command before executing.

```bash
export STAGING_PROJECT="hea-dogs-hotel-staging"
export STAGING_PROJECT_NUMBER="$(gcloud projects describe "$STAGING_PROJECT" --format='value(projectNumber)')"
export STAGING_SA="hea-staging-deployer@${STAGING_PROJECT}.iam.gserviceaccount.com"
export STAGING_POOL="github-staging"
export STAGING_PROVIDER="hea-dogs-hotel-staging"

# 1. Enable required APIs
gcloud services enable \
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  sts.googleapis.com \
  serviceusage.googleapis.com \
  firebase.googleapis.com \
  firebaserules.googleapis.com \
  firestore.googleapis.com \
  firebaseapphosting.googleapis.com \
  developerconnect.googleapis.com \
  --project="$STAGING_PROJECT"

# 2. Create dedicated Staging deployer service account (keyless)
gcloud iam service-accounts create hea-staging-deployer \
  --project="$STAGING_PROJECT" \
  --display-name="HEA Staging GitHub Actions Deployer"

# 3. Create custom least-privilege deployment role (no Owner/Editor, no document/user reads)
gcloud iam roles create heaStagingDeployer \
  --project="$STAGING_PROJECT" \
  --title="HEA Staging CI/CD Deployer" \
  --description="Least-privilege rules, indexes, App Hosting rollout and metadata verification" \
  --permissions="\
firebase.projects.get,\
serviceusage.services.use,\
serviceusage.services.get,\
firebaserules.rulesets.create,\
firebaserules.rulesets.get,\
firebaserules.releases.get,\
firebaserules.releases.create,\
firebaserules.releases.update,\
datastore.databases.get,\
datastore.databases.getMetadata,\
datastore.indexes.list,\
datastore.indexes.get,\
datastore.indexes.create,\
datastore.indexes.update,\
datastore.indexes.delete,\
firebaseapphosting.backends.get,\
firebaseapphosting.backends.list,\
firebaseapphosting.builds.create,\
firebaseapphosting.builds.get,\
firebaseapphosting.builds.list,\
firebaseapphosting.rollouts.create,\
firebaseapphosting.rollouts.get,\
firebaseapphosting.rollouts.list,\
firebaseapphosting.traffic.get,\
firebaseapphosting.operations.get,\
developerconnect.gitRepositoryLinks.get,\
developerconnect.gitRepositoryLinks.fetchReadToken"

gcloud projects add-iam-policy-binding "$STAGING_PROJECT" \
  --member="serviceAccount:${STAGING_SA}" \
  --role="projects/${STAGING_PROJECT}/roles/heaStagingDeployer"

# Optional (ONLY if Storage rules verification/deployment is separately approved):
# gcloud storage buckets add-iam-policy-binding "gs://${STAGING_PROJECT}.firebasestorage.app" \
#   --member="serviceAccount:${STAGING_SA}" \
#   --role="roles/storage.bucketViewer"

# 4. Create isolated Staging Workload Identity Pool and GitHub OIDC Provider
gcloud iam workload-identity-pools create "$STAGING_POOL" \
  --project="$STAGING_PROJECT" \
  --location="global" \
  --display-name="GitHub Actions Staging Pool"

gcloud iam workload-identity-pools providers create-oidc "$STAGING_PROVIDER" \
  --project="$STAGING_PROJECT" \
  --location="global" \
  --workload-identity-pool="$STAGING_POOL" \
  --display-name="GitHub OIDC Staging Provider" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.ref=assertion.ref,attribute.environment=assertion.environment,attribute.job_workflow_ref=assertion.job_workflow_ref" \
  --attribute-condition="assertion.repository_id == '888471015' && assertion.repository_owner_id == '35706795' && assertion.ref == 'refs/heads/master' && assertion.environment == 'staging' && assertion.job_workflow_ref == 'shlomoglik/hea-dogs-hotel/.github/workflows/deploy-staging.yml@refs/heads/master'"

# 5. Bind workloadIdentityUser ONLY to the narrowly scoped federated principal
gcloud iam service-accounts add-iam-policy-binding "$STAGING_SA" \
  --project="$STAGING_PROJECT" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${STAGING_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${STAGING_POOL}/attribute.repository_id/888471015"

# 6. Print the exact GCP_WIF_PROVIDER value for GitHub Environment "staging"
echo "projects/${STAGING_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${STAGING_POOL}/providers/${STAGING_PROVIDER}"
```

### Copyable Owner-Only Bootstrap Commands — Production (Blocked Until Readiness Approved)

Do **not** run until the Production Activation Checklist below is complete (including keyless Production runtime support, `apphosting.production.yaml`, and verified backup/rollback):

```bash
export PROD_PROJECT="<VERIFIED_PRODUCTION_PROJECT_ID>"
export PROD_PROJECT_NUMBER="$(gcloud projects describe "$PROD_PROJECT" --format='value(projectNumber)')"
export PROD_SA="hea-production-deployer@${PROD_PROJECT}.iam.gserviceaccount.com"
export PROD_POOL="github-production"
export PROD_PROVIDER="hea-dogs-hotel-production"

gcloud services enable \
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  sts.googleapis.com \
  serviceusage.googleapis.com \
  firebase.googleapis.com \
  firebaserules.googleapis.com \
  firestore.googleapis.com \
  firebaseapphosting.googleapis.com \
  developerconnect.googleapis.com \
  --project="$PROD_PROJECT"

gcloud iam service-accounts create hea-production-deployer \
  --project="$PROD_PROJECT" \
  --display-name="HEA Production GitHub Actions Deployer"

gcloud iam roles create heaProductionDeployer \
  --project="$PROD_PROJECT" \
  --title="HEA Production CI/CD Deployer" \
  --description="Least-privilege rules, indexes, App Hosting rollout and metadata verification" \
  --permissions="\
firebase.projects.get,\
serviceusage.services.use,\
serviceusage.services.get,\
firebaserules.rulesets.create,\
firebaserules.rulesets.get,\
firebaserules.releases.get,\
firebaserules.releases.create,\
firebaserules.releases.update,\
datastore.databases.get,\
datastore.databases.getMetadata,\
datastore.indexes.list,\
datastore.indexes.get,\
datastore.indexes.create,\
datastore.indexes.update,\
datastore.indexes.delete,\
firebaseapphosting.backends.get,\
firebaseapphosting.backends.list,\
firebaseapphosting.builds.create,\
firebaseapphosting.builds.get,\
firebaseapphosting.builds.list,\
firebaseapphosting.rollouts.create,\
firebaseapphosting.rollouts.get,\
firebaseapphosting.rollouts.list,\
firebaseapphosting.traffic.get,\
firebaseapphosting.operations.get,\
developerconnect.gitRepositoryLinks.get,\
developerconnect.gitRepositoryLinks.fetchReadToken"

gcloud projects add-iam-policy-binding "$PROD_PROJECT" \
  --member="serviceAccount:${PROD_SA}" \
  --role="projects/${PROD_PROJECT}/roles/heaProductionDeployer"

gcloud iam workload-identity-pools create "$PROD_POOL" \
  --project="$PROD_PROJECT" \
  --location="global" \
  --display-name="GitHub Actions Production Pool"

gcloud iam workload-identity-pools providers create-oidc "$PROD_PROVIDER" \
  --project="$PROD_PROJECT" \
  --location="global" \
  --workload-identity-pool="$PROD_POOL" \
  --display-name="GitHub OIDC Production Provider" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.ref=assertion.ref,attribute.environment=assertion.environment,attribute.job_workflow_ref=assertion.job_workflow_ref" \
  --attribute-condition="assertion.repository_id == '888471015' && assertion.repository_owner_id == '35706795' && assertion.ref == 'refs/heads/master' && assertion.environment == 'production' && assertion.job_workflow_ref == 'shlomoglik/hea-dogs-hotel/.github/workflows/deploy-production.yml@refs/heads/master'"

gcloud iam service-accounts add-iam-policy-binding "$PROD_SA" \
  --project="$PROD_PROJECT" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${PROD_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${PROD_POOL}/attribute.repository_id/888471015"

echo "projects/${PROD_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${PROD_POOL}/providers/${PROD_PROVIDER}"
```

## 5. GitHub Environments Configuration

Configure in **GitHub Repository Settings → Environments**:

### Environment: `staging`

- **Deployment branches and tags:** Selected branches only → `master`.
- **Required reviewers:** Optional (owner policy is automatic deployment after CI passes on `master`).
- **Environment variables:**
  - `GCP_WIF_PROVIDER`: output of Staging bootstrap step 6 (`projects/<num>/locations/global/workloadIdentityPools/github-staging/providers/hea-dogs-hotel-staging`).
  - `GCP_DEPLOYER_SA`: `hea-staging-deployer@hea-dogs-hotel-staging.iam.gserviceaccount.com`.
  - `STAGING_APPHOSTING_BACKEND`: `hea-staging`.
  - `STAGING_APPHOSTING_LOCATION`: verified region of `hea-staging` (inspect in Firebase Console → App Hosting → `hea-staging` → Settings, e.g. `us-central1` or `europe-west4`).
  - `STAGING_DEPLOY_ENABLED`: leave unset until bootstrap is complete; set to `true` only when ready to activate.
  - `STAGING_STORAGE_RULES_ENABLED`: leave unset (`false`) unless private-image Storage rules deployment is explicitly approved.

### Environment: `production`

- **Deployment branches and tags:** Selected branches only → `master`.
- **Required reviewers:** **Required** — add the repository owner. Do **not** enable self-approval bypass or allow unreviewed runs.
- **Prevent self-review:** Configure per owner preference (single-owner repos require owner as reviewer).
- **Environment variables (set only when Production readiness checklist is complete):**
  - `PRODUCTION_PROJECT_ID`: verified Production Firebase project ID.
  - `PRODUCTION_APPHOSTING_BACKEND`: verified Production App Hosting backend ID.
  - `PRODUCTION_APPHOSTING_LOCATION`: verified Production App Hosting region.
  - `GCP_WIF_PROVIDER`: output of Production bootstrap (`github-production` pool).
  - `GCP_DEPLOYER_SA`: `hea-production-deployer@<PRODUCTION_PROJECT_ID>.iam.gserviceaccount.com`.
  - `PRODUCTION_DEPLOY_ENABLED`: leave unset until all Production blockers are resolved and approved.

## 6. App Hosting Automatic Rollout Coordination

### Staging (`hea-staging`)

The existing Staging backend (`hea-dogs-hotel-staging` / `hea-staging`) currently has **Automatic rollouts: Enabled** on branch `master`.

1. **Before activating GitHub Actions Staging deployment:** Leave Firebase automatic rollouts as-is so no existing behavior changes unexpectedly.
2. **During bootstrap test:** Run `Deploy Staging` manually via `workflow_dispatch` with the current `master` SHA to confirm WIF auth, rules/index publication, App Hosting rollout creation, and `verify-deploy.ts` all succeed.
3. **Transition to GitHub-coordinated rollouts:** Once the bootstrap run succeeds, disable Firebase Console automatic rollouts on `hea-staging` (**Firebase Console → App Hosting → `hea-staging` → Settings → Deployment → Automatic rollouts → Off**). This prevents Firebase from starting an uncoordinated build on `master` push before `Boarding checks` passes and before `firestore.rules` / `firestore.indexes.json` are published.
4. **Verify:** Subsequent `verify-deploy.ts` evidence records `appHosting.autoRolloutDisabled: true`.

### Production

- Verify in Firebase Console (and any legacy hosting provider, e.g. Vercel or Firebase Hosting GitHub integrations) that **no independent automatic rollout mechanism** is connected to `master` or any branch that could bypass the GitHub Environment `production` reviewer approval gate.

## 7. Deployment Verification and Release Evidence

- Local development continues to use `npm run check:staging` (`scripts/staging/run.ts` + `scripts/staging/check.ts`), which strictly enforces isolated keyless user/impersonated ADC (`assertLocalAdc`).
- CI/CD uses `scripts/cicd/verify-deploy.ts` (`scripts/cicd/verify.ts`), which refuses to run outside `GITHUB_ACTIONS`, allows only `GET` metadata requests to five fixed Google API hosts (`firebase.googleapis.com`, `firebaserules.googleapis.com`, `firestore.googleapis.com`, `storage.googleapis.com`, `firebaseapphosting.googleapis.com`), and blocks any `/documents`, `/accounts`, `/users`, or `/o` path.
- Each successful run uploads an immutable 90-day artifact (`staging-release-evidence-<sha>` or `production-release-evidence-<sha>`) containing:
  - Pre-deployment snapshot (`previousFirestoreRuleset`, `previousStorageRuleset`, `previousAppHosting.activeBuild`, `previousAppHosting.commitSha`)
  - Verified project ID & project number, commit SHA, UTC timestamp, active ruleset names, index readiness summary, and active App Hosting build/rollout state.

## 8. Failure Handling and Rollback Procedures

**Important:** Rules, indexes, application code, and Firestore data changes are **not** atomic. Never run destructive cleanup or automatic data migrations during rollback.

| Failure Scenario | Built-in Safeguard | Owner Recovery Action |
| --- | --- | --- |
| Rules compilation failure | `firebase deploy --only firestore:rules` fails before updating release; workflow stops before App Hosting rollout | Fix `firestore.rules` in a new PR, merge, and let CI/CD redeploy. |
| Partial deployment failure (e.g. rules published, App Hosting build fails) | Pre-deploy snapshot already captured; verification fails; `staging-release-evidence-<sha>` is NOT uploaded (blocks Production promotion) | Inspect build logs; either fix forward or republish previous ruleset from `pre-deploy.json`. |
| Failed or delayed index creation | `verify-deploy.ts` fails if any index state is not `READY`, halting before App Hosting rollout | Monitor index build in Firebase Console → Firestore → Indexes; retry `Deploy Staging` via `workflow_dispatch` with the exact SHA once `READY`. |
| App Hosting build or rollout failure | `firebase apphosting:rollouts:create` polls both build and rollout operations; existing live traffic stays on the previous healthy build; post-deploy verification fails | Inspect Cloud Build logs in Firebase Console; fix forward or roll back rules if needed. |
| Post-deployment verification failure | Workflow exits non-zero; no release evidence artifact is uploaded; Production promotion is blocked | Compare verification error against `pre-deploy.json` and Console metadata. |
| Concurrent or stale deployments | `concurrency.cancel-in-progress: false` serializes runs; automatic `workflow_run` rejects commits older than `origin/master` | If a manual re-deploy of a specific commit is needed, use `workflow_dispatch` with that exact 40-char SHA. |
| Accidental cross-environment target | Hard-coded project/backend/SA assertions in workflows and `assertDeployTarget()` fail before authentication | Correct the misconfigured GitHub Environment variable. |
| Unauthorized credential request | WIF attribute condition rejects non-matching repo ID, owner ID, branch, environment, or workflow ref | Review Cloud Audit Logs (`sts.googleapis.com`, `iamcredentials.googleapis.com`). |

### Republishing Previous Firestore Rules

From the pre-deploy snapshot artifact (`previousFirestoreRuleset`, e.g. `projects/hea-dogs-hotel-staging/rulesets/<id>`), an authorized owner can restore the prior ruleset release without modifying Git history:

```bash
# Restore a previously known-good ruleset release (replace <PROJECT_ID> and <RULESET_ID>)
gcloud auth print-access-token | xargs -I{} curl -sS -X PATCH \
  -H "Authorization: Bearer {}" \
  -H "Content-Type: application/json" \
  -H "x-goog-user-project: <PROJECT_ID>" \
  "https://firebaserules.googleapis.com/v1/projects/<PROJECT_ID>/releases/cloud.firestore" \
  -d '{"release":{"name":"projects/<PROJECT_ID>/releases/cloud.firestore","rulesetName":"projects/<PROJECT_ID>/rulesets/<RULESET_ID>"}}'
```

Or check out the previously verified commit SHA and run `Deploy Staging` via `workflow_dispatch` with that exact `commit_sha` (which re-publishes its `firestore.rules` and creates a new App Hosting rollout pinned to that exact SHA).

### Restoring a Previous App Hosting Rollout

1. Retrieve `previousAppHosting.commitSha` from the `staging-release-evidence-<sha>` (or `staging-pre-deploy.json`) artifact.
2. Either:
   - Run `Deploy Staging` via `workflow_dispatch` with `commit_sha = <previousAppHosting.commitSha>` (preferred: keeps rules, indexes, and app aligned), **or**
   - In Firebase Console → App Hosting → `hea-staging` → Rollouts, roll back traffic to the previous `READY` build if rules are already compatible.

## 9. Staging Activation Checklist

- [ ] Merge the CI/CD PR into `master` and confirm `Boarding checks` passes on `master` (Staging deploy stays safely skipped while `STAGING_DEPLOY_ENABLED` is unset).
- [ ] Confirm `hea-staging` region in Firebase Console → App Hosting → `hea-staging`.
- [ ] Run the Staging WIF & IAM bootstrap commands above as project owner.
- [ ] Verify `hea-local-dev` was not modified.
- [ ] Configure GitHub Environment `staging` (branch restriction `master`, variables `GCP_WIF_PROVIDER`, `GCP_DEPLOYER_SA`, `STAGING_APPHOSTING_BACKEND=hea-staging`, `STAGING_APPHOSTING_LOCATION=<region>`).
- [ ] Set `STAGING_DEPLOY_ENABLED=true` in GitHub Environment `staging`.
- [ ] Run `Deploy Staging` via `workflow_dispatch` with the verified `master` commit SHA and confirm `staging-release-evidence-<sha>` is uploaded.
- [ ] Disable Firebase Console automatic rollouts on `hea-staging` so GitHub Actions is the sole rollout coordinator.
- [ ] Verify local `npm run check:staging` now passes against the published `firestore.rules`.

## 10. Separate Production Activation Checklist (Currently Blocked)

Production promotion remains blocked until **all** of the following are independently completed and owner-approved:

- [ ] **Application runtime compatibility:** Implement and review keyless Production build/runtime target support in `src/lib/firebase/target.ts` and `src/lib/firebase/admin.ts` (currently only `hea-dogs-hotel-staging` uses keyless ADC; non-staging falls back to legacy `FIREBASE_ADMIN_PRIVATE_KEY` / `FIREBASE_ADMIN_CLIENT_EMAIL`).
- [ ] **Production App Hosting config:** Create and review `apphosting.production.yaml` pinned to the verified Production project ID, with approved runtime role allowlists and feature flags.
- [ ] **Production infrastructure verification:** Confirm the Production Firebase project ID, Firestore Native `(default)` database, existing Auth settings, linked Web App, App Hosting backend, and confirm **no** independent automatic rollout mechanism is active.
- [ ] **Backup, migration, and rollback rehearsal:** Complete the backup, restore, and cutover gates in [docs/cutover.md](cutover.md).
- [ ] **Isolated Production WIF bootstrap:** Run the Production WIF & IAM bootstrap commands (`github-production` pool + `hea-production-deployer`).
- [ ] **GitHub Environment `production`:** Configure Required Reviewers (owner), restrict branch to `master`, set Production environment variables, and set `PRODUCTION_DEPLOY_ENABLED=true`.
- [ ] **First promotion:** Dispatch `Promote Production` with a Staging-verified `commit_sha`, inspect the pre-approval summary, and explicitly approve the `production` gate.

## 11. Official Documentation References

- [GitHub Actions: Configuring OpenID Connect in Google Cloud Platform](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-google-cloud-platform)
- [GitHub Actions: Using environments for deployment](https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-deployments/managing-environments-for-deployment)
- [Google Cloud: Workload Identity Federation with deployment pipelines](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)
- [Google Cloud: `google-github-actions/auth`](https://github.com/google-github-actions/auth)
- [Firebase App Hosting: Rollouts and configuration](https://firebase.google.com/docs/app-hosting/rollouts)
- [Firebase CLI: Deploying security rules and indexes](https://firebase.google.com/docs/cli#deployment)
