# HEA MCP Staging preparation

Reviewed 2026-12-30 UTC. This assessment is read-only. The approved scope is planning and metadata review. Provisioning, billing decisions, IAM and configuration changes, CI dispatch, deployment and hosted client testing each require separate authorization.

## Verified state

**Subsequent incident.** [#87](https://github.com/shlomoglik/hea-dogs-hotel/issues/87) supersedes the earlier Developer Connect diagnosis below. WIF and rules/index verification passed before build creation failed on runtime delegation. Follow the [Staging runbook](cicd.md#staging-runtime-delegation-and-revocation-owner-only) before any recovery.

- The checked branch started at `05c517e094d0264eb1a8fe5f494e846904e0ced3`. The remote `master` observed in this review was `d93f90e37637ff118312386efa3b5c4a391ecb21`. The existing rollout workflow is for the App Hosting backend `hea-staging` in `hea-dogs-hotel-staging` (`509318076303`). It requires an eligible exact master SHA and passing CI, gates mutations on `STAGING_DEPLOY_ENABLED=true`, and checks the backend, repository link, traffic and auto-rollout status. Even the read-only workflow mode dispatches Actions. This review did not dispatch it. GitHub permitted run metadata but returned HTTP 403 for the Staging environment variables, so the current flag values are unverified. [Workflow](../.github/workflows/deploy-staging.yml) · [Existing release and rollback controls](cicd.md)
- GitHub confirms the last observed run failed at **Roll out exact commit on existing Staging App Hosting backend**. The prior incident report records HTTP 403 for `developerconnect.gitRepositoryLinks.fetchReadToken` after the rules and index verification step. The detailed failed log was unavailable during the read-only review. GitHub listed the metadata snapshot artifact, but its download destination denied access. The owner has since verified IAM policy and link inventory below. A fresh live WIF run, actual token fetch, active traffic and rollout remain unverified. [Recorded failed job](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50980739776/job/157388049484)
- Local emulator evidence exists for genuine browser sign-in, scope consent, PKCE, exact callback, resource isolation and disconnect, including Inspector's code-only mode. The present issuer and MCP harness require loopback and emulators. A hosted entry point and its operational safeguards are future implementation. [Local evidence](mcp-oidc-browser.md)

### Owner-verified Developer Connect policy, December 30

- Initially, Policy Troubleshooter returned `get=GRANTED` and `fetchReadToken=NOT_GRANTED` for `hea-staging-deployer`. The existing `heaStagingRepoLinkReader` role contained only `developerconnect.gitRepositoryLinks.get` and had an unconditional binding.
- The owner created `heaStagingRepoTokenReader` with only `developerconnect.gitRepositoryLinks.fetchReadToken` and first tried an exact link-name condition. Troubleshooter reported `UNKNOWN_CONDITIONAL` without context, and `NOT_GRANTED` with both explicit name formats tested. The role permission was `INCLUDED` and the condition evaluated false. The failed conditional binding remains a cleanup candidate for the owner after separate approval.
- Asset inventory returned exactly two links in project `hea-dogs-hotel-staging`:
  - `projects/hea-dogs-hotel-staging/locations/europe-west4/connections/apphosting-github-conn-a6kyqin/gitRepositoryLinks/shlomoglik-hea-dogs-hotel`
  - `projects/hea-dogs-hotel-staging/locations/us-east4/connections/apphosting-github-conn-sx6anb6/gitRepositoryLinks/shlomoglik-hea-dogs-hotel`
- The owner's script independently confirmed that both `cloneUri` values identify `shlomoglik/hea-dogs-hotel` before binding the token-reader role to the deployer without a condition in this dedicated Staging project. The post-change results were `fetchReadToken=GRANTED` and `fetchReadWriteToken=NOT_GRANTED`. This grant covers all current and future Developer Connect links in this Staging project. Review IAM before linking any other repository.

These are owner-supplied policy and inventory results. They do not establish which regional link the backend currently uses or prove a live WIF exchange, successful token fetch or rollout.

## Proposed first hosted topology

Keep the existing HEA App Hosting backend for the customer-facing sign-in and consent. Prefer two small, request-billed Cloud Run services in the same Staging project, in compatible regions close to the database. Use the assigned HTTPS `run.app` origins if accepted by the intended client. Confirm the actual App Hosting origin and data location before picking regions or registering callbacks. The names and database IDs below are proposals.

| Boundary | Proposed responsibility and minimum access |
| --- | --- |
| App Hosting `hea-staging` | Existing Firebase login and HEA consent. Reuse the verified Firebase UID. Admit only owner-approved synthetic UIDs. Use existing keyless runtime credentials and an explicit data target for the trial. Keep the regular app and its default DB outside the MCP data path. |
| Cloud Run issuer `hea-mcp-issuer-staging` | Dedicated runtime identity. Persist issuer sessions, grants and revocation barriers in an isolated named database such as `hea-mcp-issuer-trial`. Database-scoped write permissions there. Read consent in the separate named trial database, or use an authenticated HEA backchannel for current eligibility. Read only individual issuer secrets from Secret Manager. |
| Cloud Run resource `hea-mcp-resource-staging` | Separate runtime identity. Use an authenticated RFC 7662 introspection client at the expected issuer. Require live consent, verified UID binding, exact client, audience and `dogs:read`. Read-only role on a separate named synthetic workspace database such as `hea-mcp-data-trial`. No issuer DB role, no default DB access and no Firebase Auth admin role. |
| Deployers and verifiers | Keep the App Hosting WIF deployer distinct from runtimes and the owner metadata reader. A future Cloud Run deploy identity needs only approved service deployment, artifact access and `iam.serviceAccounts.actAs` on its own runtime identities. Do not extend the existing App Hosting deployer or give workloads project-wide developer roles by default. |

Firestore server SDK calls use IAM. Firebase client rules cannot constrain those calls. Verify named-database IAM conditions, no inherited rights that reach other databases and an explicit named database in each server SDK call. Validate default-deny rules for browser clients separately. A synthetic UID allowlist is needed because Firebase Auth is project-scoped. The preferred identity check stays in the trusted HEA server. It verifies a fresh Firebase ID token and account status, then passes a short-lived one-time assertion to the issuer via an authenticated backchannel. Verify the calling service identity and audience, and bind the assertion to the issuer interaction, original browser state, UID, client, exact resource and approved scope. Avoid project-wide Auth read grants for the outset. If any future design needs direct Auth access, separately review project-level visibility before granting it. [Firestore server IAM](https://cloud.google.com/firestore/native/docs/security/iam) · [Manage Firestore databases](https://cloud.google.com/firestore/native/docs/manage-databases) · [Cloud Run service identity](https://cloud.google.com/run/docs/securing/service-identity)

Keep the issuer and resource HTTPS origins canonical, and pin their metadata, audience and exact redirect URI. Store cookies on the issuer host with `Secure`, `HttpOnly` and narrowly scoped paths. Verify `SameSite` behavior with top-level browser navigation. The loopback flow's cross-origin cookie behavior does not establish how browsers handle `run.app` and App Hosting on different sites. Prefer top-level return to the issuer with an opaque short-lived continuation and same-origin confirmation. Keep Firebase credentials out of redirects and out of the MCP resource. Plan separate versioned Secret Manager entries for cookie signing, stable issuer signing keys if applicable, and confidential introspection client auth. Use the attached runtime service accounts and ADC. Grant `roles/secretmanager.secretAccessor` only on each required secret, and keep secrets out of revision metadata, logs and browser builds. Public Cloud Run ingress (if approved) is transport reachability. OAuth still authorizes every resource request. Authenticate introspection and administrative endpoints separately. [Public Cloud Run ingress](https://cloud.google.com/run/docs/authenticating/public) · [Cloud Run secrets](https://cloud.google.com/run/docs/configuring/services/secrets)

### Cost and deployment options

| Option | Tradeoff |
| --- | --- |
| Two new direct Cloud Run services plus existing App Hosting | Preferred. Separate identities, secrets, deploys and rollback. Both services can scale to zero on request billing. Two service definitions alone do not require two always-on instances. Begin with zero minimums, 1 vCPU and 0.5 GiB each, bounded request durations and one maximum instance per service for the synthetic trial. Review streaming and concurrency under synthetic load before raising caps. |
| One new Cloud Run service with issuer and resource routes plus existing App Hosting | Fewer deployment artifacts and a single origin. Shares a runtime identity and shutdown between issuer and resource, so the resource process inherits issuer secrets and writes. Use only if the owner explicitly accepts that tradeoff after security review. |
| Place both endpoints on the existing App Hosting backend | Avoids another public app origin, but couples auth and MCP to the app release, its runtime identity and its ingress behavior. Requires resolving the existing rollout blocker and proving streaming through App Hosting. It does not provide separate runtime credentials. |

Illustrative USD estimate using the published **Iowa (`us-central1`), request-based** Cloud Run rates at review time, before shared free allowances. At $0.000024 per active vCPU-second, $0.0000025 per active GiB-second and $0.40 per million requests, 5,000 aggregate requests billed for an assumed 0.2 s each plus 100 cold starts at 2 s would cost about **$0.03 for Cloud Run compute and requests** at 1 vCPU and 0.5 GiB. This is a scale example, not a quote or the selected region. Check actual regional SKUs, billed duration, cold starts, egress, build time, registry storage, logs and both named databases. Firestore offers exactly one free database per project. Assume any new named database is billable and model operations, index/storage, TTL deletes and backups separately. Secret Manager may charge for active versions, access and replication. App Hosting requires Blaze and draws on underlying Google Cloud product allowances. Existing usage can consume allowances, which are not per service. Review project quota, usage and shared allowances with an authorized billing viewer before provisioning. Instance limits can be exceeded temporarily, and budget alerts do not cap spending. No cost was incurred by running a hosted resource in this review. [Cloud Run prices](https://cloud.google.com/run/pricing) · [Cloud Run quotas](https://cloud.google.com/run/quotas) · [Instance caps](https://cloud.google.com/run/docs/configuring/max-instances) · [App Hosting costs](https://firebase.google.com/docs/app-hosting/costs) · [Firestore prices](https://cloud.google.com/firestore/pricing) · [Secret Manager prices](https://cloud.google.com/secret-manager/pricing) · [Registry prices](https://cloud.google.com/artifact-registry/pricing) · [Budgets](https://cloud.google.com/billing/docs/how-to/budgets)

## Mac read-only checks for an already authorized operator

Use an existing approved gcloud login in a private terminal. These commands require Bash, gcloud, curl and jq. They do not set an active project, enable APIs, access customer documents, read secrets or fetch a Developer Connect Git credential. In an existing Firebase Console session, first obtain the region of backend `hea-staging` and enter it below. The GitHub token used in this review could not read the environment variables, so the region is deliberately an input. Stop on a 401 or 403 and record the failing identity and operation privately. Use a metadata reader with backend/traffic/build read access and the applicable Policy Troubleshooter access, not the deploy role.

```bash
(
  set -euo pipefail
  set +x
  project=hea-dogs-hotel-staging
  backend=hea-staging
  deployer="hea-staging-deployer@$project.iam.gserviceaccount.com"
  gcloud auth list --filter=status:ACTIVE --format='value(account)'
  test "$(gcloud projects describe "$project" --format='value(projectNumber)')" = 509318076303
  read -r -p 'Existing hea-staging App Hosting region: ' region
  [[ "$region" =~ ^[a-z]+-[a-z]+[0-9]+$ ]]

  # Token is streamed as an HTTP header and never printed or placed in argv.
  metadata_get() {
    { printf 'Authorization: Bearer '; gcloud auth print-access-token; } |
      curl --fail --silent --show-error --proto '=https' --header @- "$1"
  }
  path="projects/$project/locations/$region/backends/$backend"
  hosting="https://firebaseapphosting.googleapis.com/v1beta/$path"
  backend_info="$(metadata_get "$hosting" | jq -ce '{name,environment,serviceAccount,repoLink:.codebase.repository}')"
  printf '%s\n' "$backend_info"
  jq -e --arg name "$path" '.name == $name and .environment == "staging"' <<<"$backend_info" >/dev/null
  link="$(jq -er '.repoLink' <<<"$backend_info")"
  [[ "$link" =~ ^projects/hea-dogs-hotel-staging/locations/[a-zA-Z0-9_-]+/connections/[a-zA-Z0-9_-]+/gitRepositoryLinks/[a-zA-Z0-9_-]+$ ]]
  metadata_get "https://developerconnect.googleapis.com/v1/$link" |
    jq '{name,cloneUri}'
  traffic="$(metadata_get "$hosting/traffic" |
    jq -ce '{policy:.rolloutPolicy,current:[.current.splits[]? | {build,percent}]}')"
  printf '%s\n' "$traffic"
  jq -e '(.policy.codebaseBranch // "") == "" or .policy.disabled == true' <<<"$traffic" >/dev/null
  active_build="$(jq -r '.current[] | select(.percent == 100) | .build' <<<"$traffic")"
  if [[ "$active_build" == "$path/builds/"* && "$active_build" != *$'\n'* ]]; then
    metadata_get "https://firebaseapphosting.googleapis.com/v1beta/$active_build" |
      jq '{name,state,sha:.source.codebase.hash}'
  fi

  for permission in developerconnect.gitRepositoryLinks.get developerconnect.gitRepositoryLinks.fetchReadToken; do
    printf 'Checking %s on %s\n' "$permission" "$link"
    gcloud policy-troubleshoot iam "//developerconnect.googleapis.com/$link" \
      --project="$project" --principal-email="$deployer" --permission="$permission" \
      --format='value(access)'
  done
)
```

Compare `cloneUri` to the expected GitHub repository and compare the exact backend link to the owner-verified inventory. Troubleshooting predicts policy. The old 403 happened after WIF and preflight progressed, so App Hosting metadata access alone is insufficient. [Backend API](https://firebase.google.com/docs/reference/apphosting/rest/v1beta/projects.locations.backends) · [Traffic API](https://firebase.google.com/docs/reference/apphosting/rest/v1beta/projects.locations.backends.traffic) · [Developer Connect permissions](https://cloud.google.com/iam/docs/roles-permissions/developerconnect) · [Policy Troubleshooter CLI](https://cloud.google.com/sdk/gcloud/reference/policy-troubleshoot/iam)

### Next non-mutating validation, gated on approval

Once Actions capacity is confirmed and the owner explicitly authorizes **one** dry run, verify the latest exact `master` revision has successful `Boarding checks` from a push and leave deployment flags off. Then run:

```bash
(
  set -euo pipefail
  repo=shlomoglik/hea-dogs-hotel
  sha="$(gh api "repos/$repo/git/ref/heads/master" --jq '.object.sha')"
  [[ "$sha" =~ ^[a-f0-9]{40}$ ]]
  passed="$(gh run list --repo "$repo" --workflow boarding.yml --branch master --event push \
    --commit "$sha" --json conclusion --jq 'any(.[]; .conclusion == "success")')"
  test "$passed" = true
  gh workflow run deploy-staging.yml --repo "$repo" --ref master \
    -f commit_sha="$sha" -f dry_run_auth_check=true \
    -f deploy_storage_rules=false -f allow_historical_rollback=false
)
```

The dry run authenticates via WIF as `hea-staging-deployer` and performs metadata preflight, including the Developer Connect repository-link **GET**. It sets `mutate=false` and skips the rollout command that requires `fetchReadToken`. With the [#87 runtime guard](cicd.md#staging-runtime-delegation-and-revocation-owner-only), dry-run success also requires the WIF caller to pass a read-only `iam.serviceAccounts.actAs` test on the exact Staging backend runtime. Earlier metadata-only results provide no such evidence. It does not establish live token-fetch success or prove that auto-rollouts are off, because dry-run preflight passes `--allow-auto-rollout-enabled`. Verify auto-rollout status independently. [Workflow](../.github/workflows/deploy-staging.yml) · [Repository-link metadata read](../scripts/cicd/verify.ts)

If the owner separately authorizes an actual credential-minting probe, an operator who **already** has approved deployer impersonation can execute the following from a private shell. Set `link` to the exact owner-verified backend repository resource established above in the same shell. This calls the read-token method and discards the response body. It checks the deployer's token fetch without touching the repository, deploying, or modifying configuration. It does not exercise GitHub WIF. If impersonation is unavailable, stop at the policy and metadata evidence. A probe from the WIF runner would require a separately approved workflow change and run.

```bash
(
  set -euo pipefail
  set +x
  deployer=hea-staging-deployer@hea-dogs-hotel-staging.iam.gserviceaccount.com
  [[ "$link" =~ ^projects/hea-dogs-hotel-staging/locations/(europe-west4/connections/apphosting-github-conn-a6kyqin|us-east4/connections/apphosting-github-conn-sx6anb6)/gitRepositoryLinks/shlomoglik-hea-dogs-hotel$ ]]
  { printf 'Authorization: Bearer '; gcloud auth print-access-token --impersonate-service-account="$deployer"; } |
    curl --silent --show-error --fail --proto '=https' --header @- \
      --request POST --output /dev/null --write-out 'fetchReadToken HTTP %{http_code}\n' \
      "https://developerconnect.googleapis.com/v1/$link:fetchReadToken"
)
```

Optional metadata after confirming read authorization. Explicitly supply the existing region. Verify in the Console the billing account status, budget and quota using the owner-approved billing viewer, without changing anything.

```bash
gcloud run services list --project=hea-dogs-hotel-staging --region="$STAGING_REGION" \
  --format='table(metadata.name,status.url,status.latestReadyRevisionName)'
gcloud firestore databases list --project=hea-dogs-hotel-staging \
  --format='table(name,locationId,type)'
```

## Go or no-go and rollback

1. **Approval gate.** Owner approves a synthetic-only plan, regional and billing limits, operator, identities, named DBs, retention and cleanup. Verify the exact repo link, WIF conditions and rollout flags. The historical App Hosting blackout and unverified current access block App Hosting activation. A separately approved direct Cloud Run trial still needs isolated data and the owner-approved HEA sign-in/consent entry point.
2. **Later changes, separately approved.** Provision only the approved Staging resources, set least-privilege bindings, configure specific Secret Manager references, and register the exact client callback. Start with distinct proposed issuer and resource enable flags both off, fail deployment configuration on an unexpected project/DB/origin, and keep the customer CTA off. No setting or flag name in this design is a live configuration contract. Record exact app SHA, image digests, runtime identities, previous revisions and traffic allocation. Deploy to an isolated revision with no default traffic where possible. Do not route public traffic to a revision tag unless explicitly approved.
3. **Synthetic smoke gate.** Under separate approval verify HTTPS metadata, PKCE and exact callback, top-level ingress and cookie behavior, one existing synthetic UID, explicit `dogs:read` and no write tools. Deny wrong account, client and audience, then disconnect and confirm the next read and code use fail. Keep refresh off for the first hosted trial. Verify denial when either service is unavailable or switched off. Monitor request volumes, timeouts, instance usage and error rates without credentials in logs.
4. **Rollback drill.** On a failed gate close the resource and CTA first, disable the test client and revoke its grants, then restore the recorded known-safe service revisions. If no safe revision exists, keep the routes inaccessible until reviewed. A rollback must not revive revoked authorizations or republish rules implicitly. Preserve exact version/traffic evidence and review cleanup independently. Later Cloud Run traffic changes are mutations, for example `gcloud run services update-traffic "$SERVICE" --to-revisions="$SAFE_REVISION=100" --region="$STAGING_REGION" --project=hea-dogs-hotel-staging`. Do not run that command during this assessment. [Cloud Run rollouts and rollback](https://cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration)
5. **ChatGPT acceptance, separately approved.** Confirm actual custom-MCP support and workspace permissions, approve the static OAuth registration with the exact callback furnished by that client, and test only the synthetic read and disconnect. A tunnel is optional and does not automatically expose the issuer. No local browser or SDK test substitutes for this hosted acceptance. [Custom MCP servers](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [OAuth with secure MCP tunnels](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels#oauth)
