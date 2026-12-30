# Secure Staging and Production CI/CD Runbook

**Staging activation gate:** The earlier bootstrap recorded Staging WIF/IAM in project `hea-dogs-hotel-staging` (`509318076303`) and GitHub environment deployment flags set to `false`. Verify current flags before any dispatch. The December 30 owner correction passed Developer Connect policy troubleshooting for `fetchReadToken` while preserving denial of `fetchReadWriteToken`. A later WIF run reached build creation and failed runtime delegation. See the [#87 recovery steps](#staging-runtime-delegation-and-revocation-owner-only). Keep deployment disabled pending separate owner approval. [Owner policy evidence and next checks](mcp-staging-preflight.md#owner-verified-developer-connect-policy-december-30)

## 1. CI/CD Architecture

Three GitHub Actions workflows enforce strict separation between untrusted PR tests, automatic Staging releases, and owner-approved Production promotions:

1. **Continuous Integration ([`.github/workflows/boarding.yml`](../.github/workflows/boarding.yml))**
   - Runs on `pull_request` and `push` to `master`.
   - Uses `permissions: { contents: read }` with zero cloud credentials and never uses `pull_request_target`.
   - Verifies the exact checked-out commit SHA (`git rev-parse HEAD`) with Node 22 (`.nvmrc`), Yarn Classic `1.22.22`, and Java 21.
   - Runs `type-check`, `lint`, `npm test -- --runInBand`, `migration:dry-run`, `build`, offline Staging checks (default and `HEA_TEST_STAGING_FEATURES=1`), `build:demo`, and `test:emulator`.
2. **Automatic Staging Deployment ([`.github/workflows/deploy-staging.yml`](../.github/workflows/deploy-staging.yml))**
   - Triggers via `workflow_run` when `Boarding checks` succeeds on a `push` to `master`, or via controlled `workflow_dispatch` with an explicit 40-character `commit_sha`.
   - `validate` job (`permissions: { contents: read, actions: read }`, no cloud credentials, no `id-token: write`) verifies the exact SHA is on `origin/master`, rejects stale revisions behind `origin/master` (unless an explicit historical rollback is requested via `allow_historical_rollback=true` + non-empty `rollback_reason`), and confirms a passing `Boarding checks` push run for that exact SHA.
   - `deploy-staging` job runs in GitHub Environment `staging` with `concurrency: { group: deploy-staging, cancel-in-progress: false }` and `permissions: { contents: read, id-token: write }`.
   - Revalidates `TARGET_SHA` against `origin/master` **after** acquiring the concurrency lock and **before** authenticating.
   - Installs dependencies (`--frozen-lockfile --ignore-scripts`) **before** `google-github-actions/auth` so package installation executes with zero cloud credentials.
   - Authenticates via Workload Identity Federation (WIF) as `hea-staging-deployer@hea-dogs-hotel-staging.iam.gserviceaccount.com` with `cleanup_credentials: true`.
   - Checks the existing Staging runtime and WIF caller’s effective `iam.serviceAccounts.actAs` before any deployment. See [runtime delegation](#staging-runtime-delegation-and-revocation-owner-only).
   - Runs fail-closed `preflight` (verifying project, Firestore Native DB, `hea-staging` backend environment `staging`, connected GitHub repo `shlomoglik/hea-dogs-hotel`, **automatic rollouts disabled**, and capturing required prior rulesets and active build `source.codebase.hash`).
   - Deploys scoped Firebase resources (`--only firestore:rules`, non-destructive `--only firestore:indexes` without `--force`, optional `--only storage` when explicitly enabled), verifies normalized rules/indexes/fieldOverrides with bounded polling, triggers `firebase apphosting:rollouts:create hea-staging --project hea-dogs-hotel-staging --git-commit "$TARGET_SHA" --force --non-interactive`, verifies 100% traffic split + `READY` build with matching `source.codebase.hash` + `SUCCEEDED` rollout, scrubs artifacts for credential patterns, always preserves `staging-pre-deploy-<sha>-<run_id>`, and uploads `staging-release-evidence-<sha>` only on full success.
3. **Production Promotion ([`.github/workflows/deploy-production.yml`](../.github/workflows/deploy-production.yml))**
   - Triggers **only** via `workflow_dispatch` with an exact 40-character `commit_sha`.
   - `verify-candidate` job (`permissions: { contents: read, actions: read }`, no cloud credentials, no `environment`) verifies `commit_sha` is on `origin/master` (with stale-release protection unless explicit historical rollback), passed `Boarding checks` on `master`, and has an unexpired `staging-release-evidence-<sha>` artifact. It posts candidate details and CI/Staging links to `$GITHUB_STEP_SUMMARY` **before** approval.
   - `promote-production` job runs in GitHub Environment `production` (requiring owner reviewer approval **before** job start and **before** any OIDC token is minted) using an isolated `hea-production-deployer` service account and separate Production WIF pool.
   - **Currently blocked by design:** Fails closed before cloud authentication unless `PRODUCTION_DEPLOY_ENABLED=true`, `PRODUCTION_READINESS_APPROVED=true`, `apphosting.production.yaml` pins `PRODUCTION_PROJECT_ID`, and `src/lib/firebase/target.ts` implements keyless `mode: 'production'` support.

All external GitHub Actions in every workflow are pinned to verified 40-character immutable commit SHAs.

## 2. Release Lifecycle and Compatibility Order

1. **Pull Request:** `Boarding checks` validates the PR head commit in local emulators only.
2. **Merge to `master`:** `Boarding checks` runs again on the exact merged commit SHA on `master`.
3. **Staging Release:** After `Boarding checks` passes on `master`:
   - Revalidate `TARGET_SHA` against `origin/master` after acquiring the concurrency lock.
   - Run fail-closed `preflight` (confirming automatic rollouts are disabled and recording rollback metadata).
   - Deploy `firestore:rules`, then non-destructive `firestore:indexes` (no `--force`), and optional `storage` only when both `STAGING_STORAGE_RULES_ENABLED=true` and `deploy_storage_rules=true`.
   - Verify Firestore rules, normalized composite indexes (with pagination and bounded polling for asynchronous `CREATING` state), and field overrides before rolling out the application.
   - Trigger `hea-staging` at the exact commit SHA via `firebase apphosting:rollouts:create --git-commit "$TARGET_SHA" --force --non-interactive`.
   - Run post-deployment verification confirming 100% traffic split, `READY` build with `source.codebase.hash === TARGET_SHA`, and `SUCCEEDED` rollout.
   - Always upload `staging-pre-deploy-<sha>-<run_id>`; upload `staging-release-evidence-<sha>` only on full success.
4. **Production Promotion:** Owner manually dispatches `Promote Production` with the exact Staging-verified `commit_sha`, reviews the pre-approval summary, approves the `production` GitHub Environment gate, and only then does Production authentication and rollout execute (once Production blockers are resolved).

### Rules, Indexes, and Phased Migration Discipline

- **Why rules/indexes deploy before App Hosting:** `firestore.rules` permits only narrowly scoped timestamp marker reads (`customerBookingSignals/{uid}`, `staffBookingSignals/review`) and denies all private record reads, collection lists, and client writes. Publishing compatible rules before app rollout prevents browser listeners from failing on a newly rolled-out build.
- **Breaking rule or schema changes:** Split any release that cannot safely support the intermediate state into a two-step phased migration.
- **Non-destructive index policy:** `firebase deploy --only firestore:indexes --non-interactive` (without `--force`) creates missing indexes and updates declared field overrides without deleting remote indexes. `datastore.indexes.delete` is intentionally omitted from the deployer IAM role. Removing obsolete indexes requires a separate owner-approved cleanup after confirming no active or rollback revision queries them.

## 3. Service Account Responsibilities and Least-Privilege IAM

Keep `hea-local-dev` (existing local developer ADC account) completely separate—do **not** grant it deployment permissions or alter its configuration.

### Staging Deployer (`hea-staging-deployer@hea-dogs-hotel-staging.iam.gserviceaccount.com`)

Scope all bindings strictly to project `hea-dogs-hotel-staging` (no `roles/owner`, no `roles/editor`, no `datastore.entities.*`, no `firebaseauth.*`, no project-level `iam.*`, no `datastore.indexes.delete`, no `storage.objects.*`, no service account keys, no `FIREBASE_TOKEN`):

| Purpose | Verified Permissions (checked against `firebase-tools@15.40.0` and Google Cloud IAM) |
| --- | --- |
| WIF impersonation (on the SA only) | `roles/iam.workloadIdentityUser` bound only to the Staging WIF federated principal |
| Attach the Staging runtime only | `roles/iam.serviceAccountUser` on `firebase-app-hosting-compute@hea-dogs-hotel-staging.iam.gserviceaccount.com` for the Staging deployer only |
| Project & API usage verification | `firebase.projects.get`, `resourcemanager.projects.get`, `serviceusage.services.get`, `serviceusage.services.use` |
| Firestore rules compilation, publication & verification | `firebaserules.rulesets.test`, `firebaserules.rulesets.create`, `firebaserules.rulesets.get`, `firebaserules.releases.list`, `firebaserules.releases.get`, `firebaserules.releases.create`, `firebaserules.releases.update` |
| Non-destructive Firestore indexes & field overrides | `datastore.databases.get`, `datastore.databases.getMetadata`, `datastore.indexes.list`, `datastore.indexes.get`, `datastore.indexes.create`, `datastore.indexes.update`, `datastore.schemas.list`, `datastore.schemas.get`, `datastore.schemas.create`, `datastore.schemas.update` |
| App Hosting rollout & verification | `firebaseapphosting.backends.get`, `firebaseapphosting.backends.list`, `firebaseapphosting.builds.create`, `firebaseapphosting.builds.get`, `firebaseapphosting.builds.list`, `firebaseapphosting.rollouts.create`, `firebaseapphosting.rollouts.get`, `firebaseapphosting.rollouts.list`, `firebaseapphosting.traffic.get`, `firebaseapphosting.operations.get` |
| Developer Connect repo metadata and read token | `developerconnect.gitRepositoryLinks.get`, `developerconnect.gitRepositoryLinks.fetchReadToken`. See the [December 30 owner correction](mcp-staging-preflight.md#owner-verified-developer-connect-policy-december-30) for the current project-scoped token grant and restriction on adding repositories. |
| Optional Storage rules (only if bucket approved; scoped to bucket only) | `storage.buckets.get` (via `roles/storage.bucketViewer` on `gs://hea-dogs-hotel-staging.firebasestorage.app`) + `firebasestorage.defaultBucket.get` for CLI default bucket lookup |

### Production Deployer (`hea-production-deployer@<PRODUCTION_PROJECT_ID>.iam.gserviceaccount.com`)

- Created in `<PRODUCTION_PROJECT_ID>` **only** when Production activation is approved.
- Uses a **separate** Production WIF pool (`github-production`), provider (`hea-dogs-hotel-production`), custom role (`heaProductionDeployer`), and repository-link-scoped Developer Connect role.
- Never shares WIF pools, providers, service accounts, or IAM bindings with Staging or `hea-local-dev`.

## 4. Keyless Authentication Setup (Workload Identity Federation)

### Required Google Cloud APIs (per target project)

`iam.googleapis.com`, `iamcredentials.googleapis.com`, `sts.googleapis.com`, `serviceusage.googleapis.com`, `firebase.googleapis.com`, `firebaserules.googleapis.com`, `firestore.googleapis.com`, `firebaseapphosting.googleapis.com`, `developerconnect.googleapis.com`.

### Verified GitHub OIDC Claim Conditions

For top-level non-reusable workflows (`.github/workflows/deploy-staging.yml` and `.github/workflows/deploy-production.yml`), GitHub emits `workflow_ref` (not `job_workflow_ref`, which applies to reusable `workflow_call` workflows) and `event_name`:

- **Immutable Repository ID:** `assertion.repository_id == '888471015'`
- **Immutable Owner ID:** `assertion.repository_owner_id == '35706795'`
- **Branch Ref:** `assertion.ref == 'refs/heads/master'`
- **Staging:**
  - `assertion.environment == 'staging'`
  - `assertion.workflow_ref == 'shlomoglik/hea-dogs-hotel/.github/workflows/deploy-staging.yml@refs/heads/master'`
  - `assertion.event_name in ['workflow_run', 'workflow_dispatch']`
- **Production:**
  - `assertion.environment == 'production'`
  - `assertion.workflow_ref == 'shlomoglik/hea-dogs-hotel/.github/workflows/deploy-production.yml@refs/heads/master'`
  - `assertion.event_name == 'workflow_dispatch'`

Forks, pull requests, other branches, other workflows, and other environments are rejected by Google STS before any token is exchanged.

### Copyable Owner-Only Bootstrap Commands — Staging

Run privately as an authorized project owner. First inspect the exact Developer Connect repository link resource name on `hea-staging`:

```bash
export STAGING_PROJECT="hea-dogs-hotel-staging"
export STAGING_PROJECT_NUMBER="$(gcloud projects describe "$STAGING_PROJECT" --format='value(projectNumber)')"
export STAGING_SA="hea-staging-deployer@${STAGING_PROJECT}.iam.gserviceaccount.com"
export STAGING_POOL="github-staging"
export STAGING_PROVIDER="hea-dogs-hotel-staging"
# Obtain exact repository link from Firebase App Hosting backend metadata:
# e.g. projects/hea-dogs-hotel-staging/locations/<region>/connections/<conn>/gitRepositoryLinks/<link>
export STAGING_REPO_LINK="<EXACT_DEVELOPER_CONNECT_REPO_LINK_RESOURCE_NAME>"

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

# 3. Create least-privilege deployment role (no Owner/Editor, no datastore.indexes.delete, no customer data)
gcloud iam roles create heaStagingDeployer \
  --project="$STAGING_PROJECT" \
  --title="HEA Staging CI/CD Deployer" \
  --description="Least-privilege rules, non-destructive indexes, App Hosting rollout and metadata verification" \
  --permissions="\
firebase.projects.get,\
resourcemanager.projects.get,\
serviceusage.services.use,\
serviceusage.services.get,\
firebaserules.rulesets.test,\
firebaserules.rulesets.create,\
firebaserules.rulesets.get,\
firebaserules.releases.list,\
firebaserules.releases.get,\
firebaserules.releases.create,\
firebaserules.releases.update,\
datastore.databases.get,\
datastore.databases.getMetadata,\
datastore.indexes.list,\
datastore.indexes.get,\
datastore.indexes.create,\
datastore.indexes.update,\
datastore.schemas.list,\
datastore.schemas.get,\
datastore.schemas.create,\
datastore.schemas.update,\
firebaseapphosting.backends.get,\
firebaseapphosting.backends.list,\
firebaseapphosting.builds.create,\
firebaseapphosting.builds.get,\
firebaseapphosting.builds.list,\
firebaseapphosting.rollouts.create,\
firebaseapphosting.rollouts.get,\
firebaseapphosting.rollouts.list,\
firebaseapphosting.traffic.get,\
firebaseapphosting.operations.get"

gcloud projects add-iam-policy-binding "$STAGING_PROJECT" \
  --member="serviceAccount:${STAGING_SA}" \
  --role="projects/${STAGING_PROJECT}/roles/heaStagingDeployer"

# 4. Scope Developer Connect read-token access strictly to the verified Staging repository link
gcloud iam roles create heaStagingRepoLinkReader \
  --project="$STAGING_PROJECT" \
  --title="HEA Staging Developer Connect Repo Link Reader" \
  --description="Scoped read-only commit lookup for App Hosting rollouts" \
  --permissions="developerconnect.gitRepositoryLinks.get,developerconnect.gitRepositoryLinks.fetchReadToken"

gcloud projects add-iam-policy-binding "$STAGING_PROJECT" \
  --member="serviceAccount:${STAGING_SA}" \
  --role="projects/${STAGING_PROJECT}/roles/heaStagingRepoLinkReader" \
  --condition="expression=resource.name == '${STAGING_REPO_LINK}',title=hea-staging-repo-link-only,description=Restrict Developer Connect access to hea-dogs-hotel Staging link"

# Optional (ONLY if Storage rules verification/deployment is separately approved):
# gcloud storage buckets add-iam-policy-binding "gs://${STAGING_PROJECT}.firebasestorage.app" \
#   --member="serviceAccount:${STAGING_SA}" \
#   --role="roles/storage.bucketViewer"

# 5. Create isolated Staging Workload Identity Pool and GitHub OIDC Provider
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
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.ref=assertion.ref,attribute.environment=assertion.environment,attribute.workflow_ref=assertion.workflow_ref,attribute.event_name=assertion.event_name" \
  --attribute-condition="assertion.repository_id == '888471015' && assertion.repository_owner_id == '35706795' && assertion.ref == 'refs/heads/master' && assertion.environment == 'staging' && assertion.workflow_ref == 'shlomoglik/hea-dogs-hotel/.github/workflows/deploy-staging.yml@refs/heads/master' && assertion.event_name in ['workflow_run', 'workflow_dispatch']"

# 6. Bind workloadIdentityUser ONLY to the Staging WIF federated principal
gcloud iam service-accounts add-iam-policy-binding "$STAGING_SA" \
  --project="$STAGING_PROJECT" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${STAGING_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${STAGING_POOL}/attribute.repository_id/888471015"

# 7. Print GCP_WIF_PROVIDER for GitHub Environment "staging"
echo "projects/${STAGING_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${STAGING_POOL}/providers/${STAGING_PROVIDER}"
```

### Staging runtime delegation and revocation (owner only)

[Incident #87](https://github.com/shlomoglik/hea-dogs-hotel/issues/87) reached Firestore rules/index readiness before [build creation failed](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/52751991614/job/163271095442) with HTTP 403 on `iam.serviceAccounts.actAs`. Preserve that rollback artifact and compare the deployed rules/indexes with the still-active application before recovery. The grant is unconfirmed. Do not replay the failed SHA or treat a cancelled CI run as passing.

1. Use the existing owner's private shell. Verify project number, selected account, and the existing [backend](https://firebase.google.com/docs/reference/apphosting/rest/v1beta/projects.locations.backends) using the [read-only inventory](mcp-staging-preflight.md#mac-read-only-checks-for-an-already-authorized-operator) or Firebase Console. Confirm the exact region matches `STAGING_APPHOSTING_LOCATION`, backend `hea-staging`, environment `staging`, and runtime below. Stop on mismatch. Inspect the current direct policy and effective access first.

```bash
project=hea-dogs-hotel-staging
runtime="firebase-app-hosting-compute@$project.iam.gserviceaccount.com"
deployer="hea-staging-deployer@$project.iam.gserviceaccount.com"
gcloud auth list --filter=status:ACTIVE --format='value(account)'
gcloud projects describe "$project" --format='value(projectNumber)' # expect 509318076303
check_staging_delegation() {
  gcloud iam service-accounts get-iam-policy "$runtime" --project="$project" \
    --flatten='bindings[].members' \
    --filter="bindings.role=roles/iam.serviceAccountUser AND bindings.members=serviceAccount:$deployer" \
    --format='table(bindings.role,bindings.members,bindings.condition)' || return 1
  gcloud policy-troubleshoot iam "//iam.googleapis.com/projects/$project/serviceAccounts/$runtime" \
    --project="$project" --principal-email="$deployer" --permission=iam.serviceAccounts.actAs
}
check_staging_delegation
```

2. Only if approved and missing, grant [Service Account User](https://docs.cloud.google.com/iam/docs/attach-service-accounts) on this one account. Attaching it allows deployed code to use its privileges. Never grant project-wide delegation, Token Creator, keys, or access to other runtimes. Do not modify the runtime's own roles. After propagation require the exact unconditional binding and effective `GRANTED`. Stop on unknown, denial, or conflicting policy.

```bash
gcloud iam service-accounts add-iam-policy-binding "$runtime" --project="$project" \
  --member="serviceAccount:$deployer" --role=roles/iam.serviceAccountUser --condition=None
check_staging_delegation
```

3. After separate approval, use a fresh passing master push SHA containing this fix. The workflow loads the [standalone guard](../scripts/cicd/staging-runtime.mjs) from master even during an approved historical rollback. Running `verify-deploy.ts preflight` alone checks metadata without testing delegation. Both dry and real runs read the configured backend and use the current WIF action's access token for [service account testIamPermissions](https://docs.cloud.google.com/iam/docs/reference/rest/v1/projects.serviceAccounts/testIamPermissions). Only an explicit `actAs` passes. A failed request can indicate an unavailable API, malformed response or expired credentials. Check configuration before changing policy. Never log tokens or response bodies. Policy Troubleshooter predicts access, synthetic tests validate control flow, and only the hosted probe tests the current WIF caller. A dry run allows automatic rollouts to be enabled and performs no deployment. Require independent confirmation that automatic rollouts are disabled before a real run. Keep #87 open until authorized deployment verifies rules, indexes, active build SHA, traffic, release evidence and synthetic smoke through `/`.

4. To revoke after owner approval, remove only the unconditional grant added here. Coordinate with the release owner since subsequent deployments and rollbacks will be blocked. Verify the direct row disappears and effective access is `NOT_GRANTED`. Investigate inherited or conditional grants if still allowed. Unknown is inconclusive. An approved WIF dry run should now stop at the runtime check. Revocation does not revert deployed rules or detach the running service.

```bash
gcloud iam service-accounts remove-iam-policy-binding "$runtime" --project="$project" \
  --member="serviceAccount:$deployer" --role=roles/iam.serviceAccountUser --condition=None
check_staging_delegation
```

**Other permissions.** Existing GETs exercise project, database, rules release, backend, repository link, traffic and any prior build reads. The CLI also lists backends, builds and rollouts, fetches a Developer Connect read token, creates a build and rollout, and polls operations. Listing and GETs on existing builds, rollouts and operations can be tested read-only. They cannot prove create permissions or access to a future operation. [Project testIamPermissions](https://docs.cloud.google.com/resource-manager/reference/rest/v1/projects/testIamPermissions) can screen individual project grants from the table above, including rules/index writes, App Hosting create/list/get and Developer Connect permissions, without changing policy. It cannot establish conditional access on a specific child resource. The [App Hosting API](https://firebase.google.com/docs/reference/apphosting/rest) documents no equivalent backend permission probe. Avoid requiring extra API enablement or broader grants for a proxy check. No repository credentials are minted by preflight. Token issuance, actual writes, service-agent access, optional bucket operations and successful rollout remain separate evidence. Access or configuration may change after preflight. Keep rollback snapshots.

### Copyable Owner-Only Bootstrap Commands — Production (Blocked Until Readiness Approved)

Do **not** execute until all Production Activation Checklist items below are independently completed and approved:

```bash
export PROD_PROJECT="<VERIFIED_PRODUCTION_PROJECT_ID>"
export PROD_PROJECT_NUMBER="$(gcloud projects describe "$PROD_PROJECT" --format='value(projectNumber)')"
export PROD_SA="hea-production-deployer@${PROD_PROJECT}.iam.gserviceaccount.com"
export PROD_POOL="github-production"
export PROD_PROVIDER="hea-dogs-hotel-production"
export PROD_REPO_LINK="<EXACT_PRODUCTION_DEVELOPER_CONNECT_REPO_LINK_RESOURCE_NAME>"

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
  --description="Least-privilege rules, non-destructive indexes, App Hosting rollout and metadata verification" \
  --permissions="\
firebase.projects.get,\
resourcemanager.projects.get,\
serviceusage.services.use,\
serviceusage.services.get,\
firebaserules.rulesets.test,\
firebaserules.rulesets.create,\
firebaserules.rulesets.get,\
firebaserules.releases.list,\
firebaserules.releases.get,\
firebaserules.releases.create,\
firebaserules.releases.update,\
datastore.databases.get,\
datastore.databases.getMetadata,\
datastore.indexes.list,\
datastore.indexes.get,\
datastore.indexes.create,\
datastore.indexes.update,\
datastore.schemas.list,\
datastore.schemas.get,\
datastore.schemas.create,\
datastore.schemas.update,\
firebaseapphosting.backends.get,\
firebaseapphosting.backends.list,\
firebaseapphosting.builds.create,\
firebaseapphosting.builds.get,\
firebaseapphosting.builds.list,\
firebaseapphosting.rollouts.create,\
firebaseapphosting.rollouts.get,\
firebaseapphosting.rollouts.list,\
firebaseapphosting.traffic.get,\
firebaseapphosting.operations.get"

gcloud projects add-iam-policy-binding "$PROD_PROJECT" \
  --member="serviceAccount:${PROD_SA}" \
  --role="projects/${PROD_PROJECT}/roles/heaProductionDeployer"

gcloud iam roles create heaProductionRepoLinkReader \
  --project="$PROD_PROJECT" \
  --title="HEA Production Developer Connect Repo Link Reader" \
  --description="Scoped read-only commit lookup for Production App Hosting rollouts" \
  --permissions="developerconnect.gitRepositoryLinks.get,developerconnect.gitRepositoryLinks.fetchReadToken"

gcloud projects add-iam-policy-binding "$PROD_PROJECT" \
  --member="serviceAccount:${PROD_SA}" \
  --role="projects/${PROD_PROJECT}/roles/heaProductionRepoLinkReader" \
  --condition="expression=resource.name == '${PROD_REPO_LINK}',title=hea-prod-repo-link-only,description=Restrict Developer Connect access to hea-dogs-hotel Production link"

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
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.ref=assertion.ref,attribute.environment=assertion.environment,attribute.workflow_ref=assertion.workflow_ref,attribute.event_name=assertion.event_name" \
  --attribute-condition="assertion.repository_id == '888471015' && assertion.repository_owner_id == '35706795' && assertion.ref == 'refs/heads/master' && assertion.environment == 'production' && assertion.workflow_ref == 'shlomoglik/hea-dogs-hotel/.github/workflows/deploy-production.yml@refs/heads/master' && assertion.event_name == 'workflow_dispatch'"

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
- **Environment variables:**
  - `GCP_WIF_PROVIDER`: output of Staging bootstrap step 7.
  - `GCP_DEPLOYER_SA`: `hea-staging-deployer@hea-dogs-hotel-staging.iam.gserviceaccount.com`.
  - `STAGING_APPHOSTING_BACKEND`: `hea-staging`.
  - `STAGING_APPHOSTING_LOCATION`: verified region of `hea-staging`.
  - `STAGING_DEPLOY_ENABLED`: leave unset until bootstrap AND disabling Firebase auto-rollouts are complete; set to `true` only when ready to activate.
  - `STAGING_STORAGE_RULES_ENABLED`: leave unset (`false`) unless private-image Storage rules deployment is explicitly approved.

### Environment: `production`

- **Deployment branches and tags:** Selected branches only → `master`.
- **Required reviewers:** **Mandatory** — add the repository owner (`shlomoglik`). GitHub pauses `promote-production` before starting the runner and before minting any OIDC token until the reviewer approves.
- **Verify via GitHub CLI (owner with repo admin access):**
  ```bash
  gh api repos/shlomoglik/hea-dogs-hotel/environments/production \
    --jq '{protection_rules: .protection_rules, deployment_branch_policy: .deployment_branch_policy}'
  ```
  Confirm `required_reviewers` includes the owner and `deployment_branch_policy.custom_branch_policies` restricts deployment to `master`.
- **Environment variables (set only when all Production blockers are resolved):**
  - `PRODUCTION_PROJECT_ID`, `PRODUCTION_APPHOSTING_BACKEND`, `PRODUCTION_APPHOSTING_LOCATION`, `GCP_WIF_PROVIDER`, `GCP_DEPLOYER_SA`.
  - `PRODUCTION_DEPLOY_ENABLED` and `PRODUCTION_READINESS_APPROVED`: both must be `'true'` to unblock promotion.

## 6. App Hosting Automatic Rollout Coordination

### Staging (`hea-staging`)

The existing `hea-staging` backend currently has **Automatic rollouts: Enabled** on branch `master`.

1. **Fail-closed safeguard:** `scripts/cicd/verify-deploy.ts preflight` inspects `traffic.rolloutPolicy` before any cloud mutation. If `codebaseBranch` is set and `disabled !== true`, preflight **aborts** before publishing rules or starting a rollout.
2. **Activation sequence:**
   - Complete the Staging WIF bootstrap and GitHub Environment variables while leaving `STAGING_DEPLOY_ENABLED` unset.
   - Disable Firebase Console automatic rollouts on `hea-staging` (**Firebase Console → App Hosting → `hea-staging` → Settings → Deployment → Automatic rollouts → Off**).
   - Set `STAGING_DEPLOY_ENABLED=true` and run `Deploy Staging` via `workflow_dispatch` with the current `master` SHA to verify end-to-end preflight, rules/indexes deployment, App Hosting rollout, and release evidence upload.

### Production

- `preflight` enforces the same fail-closed check on the Production backend (`rolloutPolicy.disabled === true` or no `codebaseBranch`). Also confirm no legacy hosting provider (e.g., Vercel or Firebase Hosting GitHub integrations) deploys automatically from `master`.

## 7. Deployment Verification, Credential Isolation & Release Evidence

- Local development uses `npm run check:staging` (`scripts/staging/run.ts` + `scripts/staging/check.ts`), keeping `assertLocalAdc` strictly restricted to isolated keyless user/impersonated ADC.
- CI/CD uses `scripts/cicd/verify-deploy.ts` (`scripts/cicd/verify.ts`), which refuses to run outside `GITHUB_ACTIONS`, allows only HTTPS `GET` metadata requests to six allowlisted Google API hosts, and rejects any `/documents`, `/accounts`, `/users`, or `/o` path.
- **Credential isolation:** Dependencies install (`--ignore-scripts`) before `google-github-actions/auth`. Because `google-github-actions/auth` writes `gha-creds-*.json` into `$GITHUB_WORKSPACE`, the immediately following step moves it to `$RUNNER_TEMP/hea-gcp-auth/wif-creds.json` (`0700`/`0600`) and updates `GOOGLE_APPLICATION_CREDENTIALS`, `CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE`, and `GOOGLE_GHA_CREDS_PATH` in `$GITHUB_ENV`. Both `cleanup_credentials: true` and an explicit `if: always()` cleanup step remove temporary credentials on success and failure. `.gitignore` also excludes `gha-creds-*.json`. No `actions/cache` is used in deployment jobs, and `scan-artifacts` verifies no credential file or material remains before any artifact upload.
- **Artifacts:**
  - `staging-pre-deploy-<sha>-<run_id>` (or `production-pre-deploy-...`): uploaded with `if: always()` after successful preflight so rollback metadata survives even if a subsequent deploy or verify step fails.
  - `staging-release-evidence-<sha>` (or `production-release-evidence-...`): uploaded **only on full success**, required by `Promote Production`.

## 8. Failure Handling and Rollback Procedures

**Important:** Rules, indexes, application code, and Firestore data changes are **not** atomic. Never run destructive cleanup or automatic data migrations during rollback.

| Failure Scenario | Built-in Safeguard | Owner Recovery Action |
| --- | --- | --- |
| Independent auto-rollout enabled | `preflight` fails closed before any cloud mutation | Disable Firebase Console automatic rollouts on the backend, then retry. |
| Missing pre-deploy metadata | `preflight` fails closed (never proceeds with empty rollback snapshot) | Inspect API health/IAM permissions and retry. |
| Rules compilation failure | `firebase deploy --only firestore:rules` fails before updating release; stops before App Hosting rollout | Fix `firestore.rules` in a new PR and merge. |
| Partial deployment failure | `pre-deploy` snapshot artifact is preserved via `if: always()`; `release-evidence` artifact is NOT uploaded | Inspect logs; fix forward or restore previous ruleset from `pre-deploy.json`. |
| Delayed or failed index build | Bounded polling waits for `CREATING` indexes; fails fast on `NEEDS_REPAIR` or timeout before App Hosting rollout | Monitor Firebase Console → Firestore → Indexes; retry `workflow_dispatch` once `READY`. |
| App Hosting build/rollout failure | `apphosting:rollouts:create` polls operations; live traffic stays on prior healthy build; verification fails | Inspect Cloud Build logs; fix forward or restore rules if needed. |
| Concurrent or stale revision | `concurrency.cancel-in-progress: false` serializes deploys; candidate revalidated against `origin/master` after lock acquisition | For intentional historical rollback, use `workflow_dispatch` with `allow_historical_rollback=true` and `rollback_reason`. |
| Unauthorized OIDC request | WIF attribute condition rejects non-matching repo ID, owner ID, ref, environment, `workflow_ref`, or `event_name` | Inspect Cloud Audit Logs (`sts.googleapis.com`, `iamcredentials.googleapis.com`). |

### Republishing Previous Firestore Rules

Retrieve `previousFirestoreRuleset` from `staging-pre-deploy-<sha>-<run_id>` and restore the release:

```bash
gcloud auth print-access-token | xargs -I{} curl -sS -X PATCH \
  -H "Authorization: Bearer {}" \
  -H "Content-Type: application/json" \
  -H "x-goog-user-project: <PROJECT_ID>" \
  "https://firebaserules.googleapis.com/v1/projects/<PROJECT_ID>/releases/cloud.firestore" \
  -d '{"release":{"name":"projects/<PROJECT_ID>/releases/cloud.firestore","rulesetName":"projects/<PROJECT_ID>/rulesets/<RULESET_ID>"}}'
```

### Explicit Historical Rollback via Workflow

1. Retrieve `previousAppHosting.commitHash` from the `pre-deploy` snapshot artifact.
2. Dispatch `Deploy Staging` (or `Promote Production`) with:
   - `commit_sha`: `<previousAppHosting.commitHash>`
   - `allow_historical_rollback`: `true`
   - `rollback_reason`: concise incident/rollback reason.

## 9. Staging Activation Checklist

Use the [current owner-approved validation path](mcp-staging-preflight.md#next-non-mutating-validation-gated-on-approval) for the next read-only check. The bootstrap commands above document the original design. Reconcile them with the owner's verified current bindings before considering changes.

- [ ] Merge PR #64 into `master` and confirm `Boarding checks` passes on `master` (Staging deploy stays safely skipped while `STAGING_DEPLOY_ENABLED=false`).
- [ ] After confirmed Actions capacity and owner approval, run read-only WIF verification with `dry_run_auth_check=true` as documented in the current validation path. Confirm runtime delegation, metadata preflight and cleanup. This does not call `fetchReadToken` or prove that auto-rollouts are off.
- [ ] Confirm `hea-staging` region, `environment: staging`, and Developer Connect `gitRepositoryLink` resource name in Firebase Console.
- [ ] Reconcile existing Staging WIF and scoped IAM, including the runtime binding above. Do not rerun bootstrap on existing resources.
- [ ] Verify `hea-local-dev` was not modified.
- [ ] Configure GitHub Environment `staging` (`master` branch policy and required variables).
- [ ] Disable Firebase Console automatic rollouts on `hea-staging`.
- [ ] Set `STAGING_DEPLOY_ENABLED=true` in GitHub Environment `staging`.
- [ ] Run `Deploy Staging` via `workflow_dispatch` with the verified `master` commit SHA and confirm both `staging-pre-deploy-...` and `staging-release-evidence-<sha>` are uploaded.
- [ ] Verify local `npm run check:staging` now passes against the published `firestore.rules`.

## 10. Separate Production Activation Checklist (Currently Blocked)

Production promotion remains blocked until **all** items below are independently completed and owner-approved:

- [ ] **Keyless Production runtime support:** Implement and review `mode: 'production'` in `src/lib/firebase/target.ts` and `src/lib/firebase/admin.ts` (replacing legacy static `FIREBASE_ADMIN_PRIVATE_KEY` / `FIREBASE_ADMIN_CLIENT_EMAIL`).
- [ ] **Production App Hosting config:** Create and review `apphosting.production.yaml` pinning `HEA_BUILD_PROJECT` and `HEA_RUNTIME_PROJECT` to the verified Production project ID.
- [ ] **Production infrastructure & auto-rollout audit:** Verify Production project ID, Firestore Native `(default)` database, existing Auth settings, linked Web App, App Hosting backend (`environment: production`), and confirm **no** independent automatic rollout mechanism is enabled.
- [ ] **Backup, migration, and rollback rehearsal:** Complete the backup, restore, and cutover gates in [docs/cutover.md](cutover.md).
- [ ] **Isolated Production WIF bootstrap:** Run the Production WIF & scoped IAM bootstrap commands (`github-production` pool + `hea-production-deployer`).
- [ ] **GitHub Environment `production`:** Configure Required Reviewers (owner), restrict branch to `master`, verify via `gh api`, set Production environment variables, and set both `PRODUCTION_DEPLOY_ENABLED=true` and `PRODUCTION_READINESS_APPROVED=true`.
- [ ] **First promotion:** Dispatch `Promote Production` with a Staging-verified `commit_sha`, inspect the pre-approval summary, and explicitly approve the `production` gate.

## 11. Official Documentation References

- [GitHub Actions: Configuring OpenID Connect in Google Cloud Platform](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-google-cloud-platform)
- [GitHub Actions: Using environments for deployment](https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-deployments/managing-environments-for-deployment)
- [Google Cloud: Workload Identity Federation with deployment pipelines](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)
- [Google Cloud: `google-github-actions/auth`](https://github.com/google-github-actions/auth)
- [Firebase App Hosting REST API v1beta (`Build`, `Traffic`, `Rollout`, `Backend`)](https://firebase.google.com/docs/reference/apphosting/rest/v1beta/projects.locations.backends.builds)
- [Cloud Firestore REST API v1 (`indexes`, `fields`)](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.collectionGroups.indexes)

### Application access release gate

Before any rollout, review the [capability migration and compatible rollback](permissions.md), Firestore rules, [runtime permissions](staging.md#access-for-owner-review) including draft deletion, and recovery evidence separately. Keep these permissions off the CI deployer. Never fall back to legacy privilege lists on rollback. Hosted activation and policy decisions require independent approval.
