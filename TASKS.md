# Staging runtime delegation · [#87](https://github.com/shlomoglik/hea-dogs-hotel/issues/87)

Branch `hotfix-staging-actas-87` from verified remote master `c052aaa1a476ac7df07179bd3d7bdebc943df29c`. Code and tests at `ddf74c0b277995bff6a8c8a0f3a1f00d2c0292a6`. The [workflow](.github/workflows/deploy-staging.yml) checks the existing backend and current WIF deployer's runtime delegation before mutations, even for approved historical rollbacks. See [owner verification and revocation](docs/cicd.md#staging-runtime-delegation-and-revocation-owner-only).

Local Node 22 evidence only. `npm test -- --runInBand scripts/cicd` passed 20 tests, including the workflow CLI with synthetic fetch. `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (192 tests), `npm run migration:dry-run` (zero writes), `npm run build`, `npm run test:staging:offline` (3 each with default and `HEA_TEST_STAGING_FEATURES=1`) and `npm run build:demo` passed. Chromium intake at `/` passed in Hebrew and English using a temporary copy of the demo runner restricted to `emulators:exec --project demo-hea-boarding --only auth,firestore` and `playwright test intake.e2e.ts`. Full Storage-enabled emulator suite excluded under the local emulator restriction.

No PR, CI dispatch, hosted probe, IAM change or rollout in this checkpoint. Owner grant remains unconfirmed. Coordinate review and fresh CI. Preserve the [failed deployment](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/52751991614/job/163271095442) snapshot. Keep #87 open pending authorized latest passing master Staging deployment, rules/index checks, active SHA and synthetic smoke.

# Kennel PR #72 · master integration

Integrated master `c052aaa1a476ac7df07179bd3d7bdebc943df29c` in `83e802cbd7af77599296007ecc227f7532648844`. The calendar keeps its read-only rules and can show staff placement history on an actual stay. The kennel board continues to use checked-in status, including same-day care, while the calendar uses its existing date and history rules. Checkout closes placements in the booking transaction.

The earlier CI run on `caaf0f61c56541672bdea7bab4b17597caa349f2` failed the Hebrew and English slow-navigation checks. Both failures were reproduced after integration with 20 earlier approved bookings. The approval response and customer booking revision showed that the write succeeded. The staff list sorts approved stays after pending stays and limits the first page to 20 entries. The updated tests use the staff search and verify the exact localized status, customer revision, delayed care load and inactive outgoing dashboard. [Earlier CI run](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/52731456577)

Tested code `9942cf267c2c0aa883859208aa1f612046428031`. On Node 22 and Java 21, `npm run type-check` (commit hook), `npm run lint`, `npm test -- --runInBand` (206 tests) and `npm run build:demo` passed. Firebase `emulators:exec --project demo-hea-boarding --only auth,firestore 'playwright test slow-navigation.e2e.ts kennels.e2e.ts'` with the demo runner environment passed all nine cases. The full `npm run test:emulator` was started separately. The PR remains in draft while the parent thread coordinates hosted checks.

# Physical kennels · [#66](https://github.com/shlomoglik/hea-dogs-hotel/issues/66)

Independent `feature-kennel-settings` from master `d93f90e37637ff118312386efa3b5c4a391ecb21`. [Architecture, permissions and acceptance](docs/kennels.md) · [Synthetic screen review](docs/kennel-screens/README.md). No PR, Actions, live access, email delivery, deployment or merge.

- Enter at `/` → Operations → Kennels → Current placements. Admins can also open Kennels from Settings. Staff can open Placement history on the board or from an expanded checked-in or completed booking. Start empty. No automatic assignment, backfill or compatibility recommendations.
- Inventory `6e8ae20`, index `d27398e`, actual-stay placement `226c92f`, history `75f24cb0fe4f3201aa740dfda1700bcd469c169f`. The demo build and initial 7/7 focused tests passed on the history implementation. Revision `ada17d82eaa28dd6cf5b13401a22f7d19e227382` adds only test-runner and browser coverage changes. Local type-check and lint passed. Jest passed 195 tests in 25 suites. The isolated normal build also passed. All 7 expanded kennel scenarios passed. All 16 access, marker, Firestore, operations and realtime regression cases passed.
- Final implementation `9892f500ec0b159fe68f15a153f190253dcff745` distinguishes positive sub-second durations from zero time. Type-check, lint and all 195 tests passed again. Demo build and 7/7 focused scenarios passed again. Reviewed and linked 17 captures from this revision. The normal build and broader regression checks above preceded this display-only change.
- Covered manager-only changes, staff reads, direct Firestore and customer denials, duplicate races, restore, check-in eligibility, replay, concurrent moves and checkout, stale overage confirmation after both configuration and occupancy changes, two live staff boards, multi-dog closure, shared time, archived labels and identical local dog IDs across owners. Owner-approved overages require explicit staff confirmation plus a reason. No change to dog care or customer booking responses.
- Next gate requires separate authorization. Full emulator suite, CI, physical devices, hosted indexes and high-volume history costs remain unverified. No hosted use until release review.

Reproduction on the selected Cloud computer uses Node 22.24.0, Java 21, system Chromium and the cached Firestore emulator. Run in the repository with its installed dependencies. The separate normal build directory preserves the demo server output. Both Playwright runs use only Auth and Firestore on loopback 9099/8180 and `demo-hea-boarding`.

```sh
export PATH=/workspace/hea-tools/node_modules/.bin:$PATH
export FIREBASE_EMULATORS_PATH=/workspace/hea-tools/emulators NEXT_TELEMETRY_DISABLED=1
node_modules/.bin/next typegen
npm run type-check
npm run lint
npm test -- --runInBand
build_dir=$(mktemp -d /tmp/hea-kennel-build.XXXXXX)
git archive HEAD | tar -x -C "$build_dir"
ln -s "$PWD/node_modules" "$build_dir/node_modules"
(cd "$build_dir" && npm run build)
npm run build:demo
mkdir -p /tmp/hea-config
export PATH=$PWD/node_modules/.bin:$PATH XDG_CONFIG_HOME=/tmp/hea-config HEA_CHROMIUM=/usr/bin/chromium CI=1
node scripts/demo.mjs kennels
node scripts/demo.mjs kennels --regression
```

# Public CI correction · 2026-12-30 UTC

HEA uses free standard GitHub-hosted runners as a public repository. Earlier local notes about waiting for the private repository's Actions quota are historical and do not apply to HEA. Production and Staging deployment gates remain unchanged.

# Staging Developer Connect owner IAM checkpoint

On `feature-mcp-draft-update` from `284e9795d284dfbbd66341dbfafe02a51c38e100`, recorded the owner's December 30 policy correction. The dedicated Staging project now reports `fetchReadToken=GRANTED` and `fetchReadWriteToken=NOT_GRANTED` for its deployer. The owner confirmed both current repository links resolve to the HEA repository. Review IAM before linking another repository. Preserve the failed conditional binding for separately approved cleanup. Inspected the workflow and verifier. After Actions capacity and owner approval, the next dry run checks WIF and repository-link metadata GET. Live `fetchReadToken` and rollout remain separate gates. No cloud action, code change, CI dispatch or deployment in this checkpoint. [Evidence and commands](docs/mcp-staging-preflight.md#owner-verified-developer-connect-policy-december-30)

# MCP Staging read-only architecture review

On `feature-mcp-draft-update` from `05c517e094d0264eb1a8fe5f494e846904e0ced3`, prepared the hosted topology, cost assumptions and Mac metadata/IAM checklist. Verified the repository gate, remote master and prior rollout failure step from GitHub metadata. The incident record identifies `developerconnect.gitRepositoryLinks.fetchReadToken` as the 403. Current IAM and backend metadata remain unverified. The Console IAM read and GitHub environment-variable read returned 403, and this workspace had no approved Cloud CLI/ADC read path. Both documented Bash blocks passed syntax checks and local links resolved. Next is an authorized metadata reader checking the exact Staging repository link and deployer permissions, followed by a separate owner go/no-go decision. No cloud changes, PR, Actions or deployment. [Hosted preflight](docs/mcp-staging-preflight.md)

# MCP routed Inspector and refresh lifecycle

On `feature-mcp-draft-update` from `c9dc7928e955553d3f32c965396b3307dba22a1b`, exact implementation `7ae21b9bba8cb51d52b05c0df15567390f40457c` passed type-check, lint, 178 unit tests, demo build, both SDK and both Inspector browser tests, issuer persistence and the reference OAuth test. The full default-off suite passed with 121 passes and 11 planned opt-in skips. The SDK rotated an approved read refresh after a new issuer process. Wrong client and resource, scope expansion, replay, consent expiry and disconnect were denied. Concurrent replay closed the grant family in the persistence suite.

Exact focused revision `97fe2368952036ae8ae457159ff4c562dd6137f3` passed type-check, lint and both Inspector modes (two browser tests each). Inspector 2.21.0 completed genuine HEA sign-in and explicit read consent in code-only mode. Dog listing succeeded and disconnect denied further calls. With refresh advertised, its `offline_access` request received HTTP 403 before consent. The browser runner also refused startup without opt-in. Keep fresh interactive authorization for Inspector. The next gate is separately authorized hosted Staging and private ChatGPT acceptance. No hosted setup, PR or Actions. [Browser and refresh proof](docs/mcp-oidc-browser.md) · [Staging gates](docs/mcp-staging-readiness.md)

# MCP browser authorization bridge

On `feature-mcp-draft-update`, exact revision `ba68cbfe31e6b4e2f7e2fdce59ef7d89b148ac9b` passed type-check, lint and both local browser binding tests. The SDK started genuine authorization, an existing verified Firebase user signed in through HEA and explicitly selected dog listing, and the SDK exchanged the callback code with S256 and called the scoped tool. The run covered wrong client and account, foreign origin, missing issuer cookie, challenge mismatch, replay, cancel, expiry and revoke before exchange or tool use. The app build, issuer restart proof and reference SDK OAuth regression passed on `109e5292877d4bfe6a30b46910b9cea70b8638f0`; the subsequent change is test-only. No hosted setup, PR or Actions. Next is separately approved hosted Staging preparation and the future private ChatGPT client gate. [Browser proof](docs/mcp-oidc-browser.md) · [Staging readiness](docs/mcp-staging-readiness.md)

# MCP persistent local issuer

On `feature-mcp-draft-update` from `138d8d0c0c72230fedb86289eaf0d3b4e718481e`, added the emulator-only Firestore adapter for the selected `oidc-provider` 9.16.4 library. Exact test revision `2a43f41e82646cb3160caca2efc7da5849bf55a9` passed type-check, lint and the local restart test including wrong client and resource denial, expiry, concurrent replay, revocation and private Firestore access. The demo build and SDK OAuth regression also passed before the final test-only assertion. The restart fixture uses existing HEA consent in a real browser and seeds authorized synthetic codes in the test worker. The verified Firebase-to-issuer browser redirect and consent bridge is the next local slice. No hosted setup, PR or Actions. [Contract and test](docs/mcp-oidc-persistence.md)

# MCP Hydra candidate gate

On `feature-mcp-draft-update` from `0165e46cf11f44ec7d72620734996c516add694a`, pinned the official Hydra OSS v26.2.0 Linux SQLite distribution and added an opt-in loopback probe. At test revision `be1fa6d35a2ca8bb45b2f1e4662a16bfdbd0e805`, `node --check scripts/mcp/probe-hydra.mjs` and `npm run lint` passed. The probe refused startup without opt-in. Both flag modes reached login for an unregistered standard `resource` but rejected an unregistered Ory `audience`. Stop before login acceptance, Firebase integration or token exchange. Next decision is to evaluate a verified newer distribution or obtain owner approval for a different issuer evaluation. No hosted setup, PR or Actions. [Hydra evidence and reproduction](docs/mcp-hydra-candidate.md)

# MCP external client and Staging readiness

On `feature-mcp-draft-update` from `58bac40`, added the owner decision and rollout document for a future Staging-only MCP trial. At test revision `287f4387d51c293f338124ed902118f129cd9c8f`, Inspector 2.21.0 independently completed discovery and OAuth code/PKCE without an injected bearer. The browser HEA approval and scripted issuer callback permitted read and create, with missing-scope and revoked access denied. The official SDK OAuth case, TypeScript, ESLint and 178 unit tests passed at the same revision.

The full run exposed a planning-test fixture collision and an intermittent English desktop focus failure in manager hours. The focused replay reproduced the focus failure twice on the branch. The archived base passed all nine repeats. The planning fixture now uses isolated dates, and the hours screen restores focus after the dialog unmounts.

Exact verified implementation `082540ef82606ec498927e7364a3d881ccbcbfa4`. Type-check, lint, 178 unit tests, demo build, 16 targeted hours browser checks, 121 default-off browser tests (8 expected opt-in skips), 21 dedicated MCP tests and both OAuth proof modes passed. Later commits update evidence only. Next is owner review of issuer, resource placement and Staging gates, then a separately authorized synthetic HTTPS trial. Hosted identity bridging, deployment and third-party client acceptance remain open. No hosted setup, PR or Actions. [Local evidence](docs/mcp-local-oauth.md) · [Staging readiness](docs/mcp-staging-readiness.md)

# Local OAuth interoperability proof

On `feature-mcp-draft-update` from `f09678c`, the official SDK 1.32.2 completed a local code + PKCE flow using oidc-provider 9.16.4. The real HEA consent UI approved only dog listing. The issuer interaction is automated. The initial test replayed the code early and the library correctly invalidated its grant. After reordering those checks, proof revision `633ac7c58a24425e51ed90bce82286ff70d7cd97` passed. Scope, wrong resource and issuer, expiry, issuer revocation and HEA consent revocation were exercised. Demo build, lint and all 178 unit tests passed for the implementation. Existing local MCP regression passed all 21 tests with standalone Inspector 1.0.10. Type-check and lint passed again at the proof test revision. The proof command refused startup without the explicit opt-in and dependency path. No hosted setup, PR or Actions. [Reproduction and limits](docs/mcp-local-oauth.md)

# MCP dog profile read · 2026-12-29 UTC

`feature-mcp-draft-update` from `3eb400d`. Added separately consented `dogs:profile:read` for an owner-only edit projection at `afb4bd2f8a6aec75dc9a015399a412b4316364a3`. Browser tests cover UI-created dogs in Hebrew and English, legacy data, update retries and access boundaries. The consent test at `a75a6d8` checks the new scope is unchecked. Unit, lint and demo build passed. Inspector 2.21.0 on Streamable HTTP `2025-11-25` discovered the three permitted tools, created, read, updated and replayed a synthetic dog, and rejected stale revision and absent dog. Test revision `c59b1aa89ab842c317958cb34ccf4e4afbc26e02` passed type-check, lint, 21 dedicated MCP tests and six isolated HE/EN dog-age and breed-suggestion browser checks. The initial two browser locator failures were corrected and both reruns passed. No full unrelated browser suite was rerun. No hosted OAuth, PR or Actions. [Tool contract](docs/mcp-emulator.md#reading-a-dog-before-editing)

# MCP local booking planning · 2026-12-29 UTC

On `feature-mcp-draft-update` from `a183d28`, added owner-only booking discovery and shared handoff suggestions with explicit new scopes. Exact local implementation passed all 19 MCP tests with the planning journey. Inspector 2.21.0 negotiated 2025-11-25 and exercised both read tools, missing scope discovery and server-side invalid-date rejection. Type-check and lint passed after moving two helpers before their callers without behavior changes. Current implementation is `7b8e96e6accf3b996fd2648f2e49bbcd85f32e3f`. Verified with npm run build:demo, npm run type-check, npm run lint, npm test -- --runInBand (178 unit tests), npm run test:mcp with Inspector CLI 1.0.10 (19 tests) and isolated playwright test next-handoff.e2e.ts (2 HE/EN browser tests). The planning journey screenshot is .local/screenshots/mcp-booking-discovery-draft.png. Full unrelated browser suite was not rerun for this feature. No PR or Actions. [Planning tool contract](docs/mcp-emulator.md#planning-a-stay)

# MCP customer dashboard · 2026-12-29 UTC

Verified dashboard implementation `902c8d16706327cb14f7518f1029b753264b4a5d` and test locator revision `9079ab48b70ad4fa3ee7aad2a329d8c5ca3828c9` on `feature-mcp-draft-update`. The customer-only dashboard action opens the existing local consent screen with a short guide. The emulator opt-in is required. Scope choice, explicit consent, decline and revoke retain their existing server checks. Lint, type-check, demo build and 178 unit tests passed. Clean MCP regression passed 18 tests. The final targeted default-off run passed 14 and skipped three opt-in cases. The complete 117-pass browser run applies to the pre-CTA security revision. Screenshots and exact commands are in [the security and regression report](docs/mcp-local-review.md). Inspector 2.21.0 verified scoped discovery and read using 2025-11-25. Hosted onboarding and newer wire protocol are unverified. No PR or Actions.

# MCP local security review · 2026-12-29 UTC

Reviewed `d93f90e..38e4a79` on `feature-mcp-draft-update`. Fixed stale unverified sessions managing grants at `7d79fd55f96d022e74e8dab0787000945548b8b1`. Local type-check, lint, 178 unit tests, demo build and all 17 MCP tests passed, including the concurrent claim regression. Inspector 2.21.0 discovery and scoped read passed independently. [Audit and limits](docs/mcp-local-review.md). Full emulator suite completed with 117 passing and 7 configuration skips. The 7 dedicated MCP checks passed in the separate 17-test run. Five MCP UI/API routes returned 404 with the flag off. No PR or Actions.

# MCP first-time onboarding · 2026-12-29 UTC

#16 · `feature-mcp-draft-update` from `b9bdf0c`. Verified implementation `8ecdfa52cc6879fdc3e5da2dc3a0180e4d07cb12`. A first-time customer follows a one-time local handoff, completes HEA's normal Email Link sign-in using the Firebase Auth Emulator mailbox and then explicitly chooses scopes and grants permission. HEA reuses the original UID/profile for the returning verified customer. Wrong account, unverified intended account, expiry, replay and decline gained no access. The scoped client created an owned dog that reopened in HEA. Booking assent and submission were denied.

- `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (23 suites / 178 tests), `npm run build:demo` and `npm run test:mcp` (17 tests with system Chromium and Inspector CLI 1.0.10) passed.
- Isolated default-off Next probe returned 404 for both `/app/settings/connect` and `/api/user/mcp-connections/handoff`. `HEA_MCP_HANDOFF_EMAIL=… npm run demo:mcp-client` verified that CLI staging produces a safe HEA link and access is denied before approval.
- Screenshots: `.local/screenshots/mcp-handoff-{he,en}-{sign-in,consent,owned-dog}.png`. The first synthetic run printed the emulator's disposable mailbox actions. The final run filtered those actions and cleaned the private temporary Firebase CLI debug directory.

[Manual reproduction and limits](docs/mcp-inspector.md). No PR or GitHub Actions. Live mailbox ownership, hosted OAuth, Google as a handoff path and current Inspector 2.21.0 remain unverified. Continue from this verified local flow when the next separately approved integration is scoped; preserve #17 and hosted Staging.


# MCP local grant lifecycle · 2026-12-29 UTC

#18 · `feature-mcp-draft-update` from `ce5a11d`. Verified implementation `7aaa8f8941e25276a2bf05629997765a5da26f40` at 05:36 UTC. Profile → Local assistant connections stages a synthetic request, approves an explicit scope subset and rejects future MCP calls after revocation or expiry. The browser receives metadata only. No hosted changes or changes to #17.

- `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (23 suites / 178 tests), and `npm run build:demo` passed.
- `npm run test:mcp` with system Chromium and the pinned Inspector CLI 1.0.10 passed all 14 emulator tests, including three lifecycle tests. Captures are `.local/screenshots/mcp-connection-{he,en}-{consent,revoked}.png`.
- `npm run demo:mcp-client` staged a request, reported access denied before approval, and exited cleanly. With the opt-in disabled, the settings page and both management APIs returned 404 in the local Next server.

[Reproduction and remaining boundaries](docs/mcp-inspector.md). No PR or GitHub Actions. Modern Inspector 2.21.0 and the 2026-07-28 wire format remain unverified. Hosted OAuth and client enrollment are separate future work. Review the local prototype before selecting any deployment or OAuth approach.


# MCP independent client · 2026-12-29 UTC

#18 · `feature-mcp-draft-update`, last verified draft-edit head `9449e01`. Added the opt-in offline test using official standalone Inspector CLI 1.0.10. The full Inspector 2.21.0 bundle hit local disk limits. See [client, reproduction and authorization notes](docs/mcp-inspector.md). Next action is exact-head local verification and review branch push, followed by the proposed synthetic grant lifecycle slice. No PR, Actions, hosted changes or changes to #17.

# MCP draft edits · 2026-12-26 UTC

#18 · `feature-mcp-draft-update` on master `d93f90e`. The scoped draft edit checkpoint `9449e01` is preserved. The [official Inspector CLI reproduction and client evidence](docs/mcp-inspector.md) verifies Streamable HTTP `2025-11-25`, independently scoped create and edit, cross-owner denial, revocation, and the authenticated HEA summary. The external test passed on `0c6c7283cb4e2e9f6012ce2e7c8cfd62816d6efd` with `HEA_INSPECTOR_CLI=… npm run test:mcp` after `npm run build:demo`. Local TypeScript, ESLint and 178 unit tests passed against the same implementation. Synthetic browser evidence is `.local/screenshots/mcp-inspector-owned-summary-en.png`.

No GitHub CI or PR for this branch. Inspector 2.21.0 could not install here (`ENOSPC`). VS Code, ChatGPT, hosted OAuth and deployment remain unverified. Next proposed #18 slice is synthetic user-visible grant lifecycle (scope selection, listing and revoke). Keep #17 and hosted Staging separate.

#16 · `feature-mcp-draft-update` on master `d93f90e`. The scoped MCP tool edits the caller's existing draft through the shared booking command. See [local reproduction and tool contract](docs/mcp-emulator.md). GitHub Actions is unavailable for this slice and no PR or CI is opened. Keep #17 and hosted Staging separate.

# Manager notification preference · 2026-12-26 UTC

[#17](https://github.com/shlomoglik/hea-dogs-hotel/issues/17) · `feature-manager-notification-preference` on master `d93f90e`. The local demo exposes the existing synthetic preference under Operations → Settings. See [the simulation guide](docs/manager-notifications.md) and [browser verification](tests/e2e/manager-notification-preference.e2e.ts). GitHub Actions minutes are unavailable until January 1, 2027. Opening even a draft would enqueue CI, so preserve the feature branch for review after reset. Real push delivery and policy remain separate.

# Form actions and dog history · 2026-12-30 UTC

Review branch `feature-form-action-layout` from `master` at `d93f90e37637ff118312386efa3b5c4a391ecb21`. The [design rule](DESIGN.md) sets the end-of-form placement. Dog Details and Booking History are independent tabs. The booking history reuses the existing owner-scoped data and links. The root sign-in and profile contact submit controls also end their forms.

The [route and dialog audit](docs/form-action-audit.md) records the full inventory, before and after, scoped controls, and the booking care decision pending under [#9](https://github.com/shlomoglik/hea-dogs-hotel/issues/9). Dog Details and the booking dialog still use the shared DogForm.

**Local evidence at implementation SHA `e13de467fab4017b858a251af7e70ceb20c7226c`.** Type-check, lint, 178 unit tests, the synthetic migration dry run, both builds and three offline Staging checks passed. Playwright passed ten focused emulator tests and four route audits. The full emulator suite passed 110 of 117 tests. Seven Google sign-in cases stopped on HTTP 403 from the Cloud network for the public Google iframe script. The test commands and scope are in the audit. Browser screenshots use only synthetic fixtures.

**Review status.** Branch review only. The requested GitHub Actions and PR hold remains in place through Dec 31. All browser verification ran against local emulators or offline fixtures.

# Secure Staging and Production CI/CD · 2026-12-21 UTC

Branch `feature-secure-cicd` from master `2330962`. Implements the owner-approved target CI/CD policy with all cloud deployments disabled by default until owner bootstrap:

- **CI (`.github/workflows/boarding.yml`)**: Preserves PR checks, adds `push` on `master` so merged commits are tested before release, pins all actions to verified 40-char commit SHAs, keeps `contents: read` only (no cloud credentials, no `pull_request_target`).
- **Staging (`.github/workflows/deploy-staging.yml`)**: Triggers on passing `Boarding checks` push on `master` or manual `workflow_dispatch` with exact 40-char `commit_sha`. Enforces `environment: staging`, serialized `concurrency`, stale-revision protection, keyless WIF (`hea-staging-deployer`), scoped deploys (`--only firestore:rules`, `--only firestore:indexes`, opt-in `--only storage`), exact `--git-commit` App Hosting rollout on `hea-staging`, metadata-only pre-deploy snapshot and post-deploy verification (`scripts/cicd/verify-deploy.ts`), and `staging-release-evidence-<sha>` artifact. Safely disabled until `STAGING_DEPLOY_ENABLED=true`.
- **Production (`.github/workflows/deploy-production.yml`)**: Manual `workflow_dispatch` only with exact `commit_sha`, pre-approval `verify-candidate` job checking CI + Staging evidence before approval, `environment: production` reviewer gate before `id-token: write` and isolated `hea-production-deployer` WIF auth. Blocked by design until keyless Production runtime support (`src/lib/firebase/target.ts`, `src/lib/firebase/admin.ts`), `apphosting.production.yaml`, backup/cutover gates, and `PRODUCTION_DEPLOY_ENABLED=true` are completed and approved.
- **Docs & tests**: Added `docs/cicd.md` runbook, updated `docs/staging.md` and `docs/cutover.md`, added `scripts/cicd/verify.test.ts` and `scripts/cicd/workflows.test.ts`. Hardening pass completed (OIDC `workflow_ref` + `event_name`, `actions: read` on validation jobs only, App Hosting `source.codebase.hash` + 100% traffic split + bounded polling, fail-closed preflight requiring automatic rollouts disabled, paginated/normalized Firestore indexes + fieldOverrides + non-destructive IAM without `datastore.indexes.delete`, Developer Connect IAM condition, pre-deploy rollback artifact preserved with `if: always()`, stale-release revalidation + explicit historical rollback inputs, credential-free `--ignore-scripts` install before WIF auth + artifact leak scan). Local checks passed: `type-check`, `lint`, `npm test -- --runInBand` (23 suites, 174 tests), `migration:dry-run`, `build`, `test:staging:offline` default (3/3) and `HEA_TEST_STAGING_FEATURES=1` (3/3), `build:demo` + `test:emulator` (116/116). GitHub Environments `staging` and `production` configured via API with all deployment flags set to `false`; PR #64 remains in draft awaiting CI on the latest head.

# Staging feature readiness · 2026-12-21 UTC

#12 and #57 · Branch `feature-staging-image-auth-readiness` on master `8bf9e3a`. #56 and #59 are merged. Staging-only photo and sign-in opt-ins and metadata preflight are under verification. Default App Hosting flags stay unset. See the [Staging checklist](docs/staging.md#private-images-and-additional-sign-in-methods). Hosted settings, runtime IAM and rollout remain separately gated.

# Demo sign-in methods · 2026-12-21 UTC

[#57](https://github.com/shlomoglik/hea-dogs-hotel/issues/57) · `feature-google-email-link` from master `452103c`. Existing root password login is preserved. The branch adds Google and mailbox-link sign-in in the synthetic emulator, with UID-bound account-link completion and review instructions. See the [sign-in walkthrough, tests and hosted gate](docs/sign-in-methods.md). Hosted sign-in and external MCP OAuth stay separate.

# Shared form controls · 2026-12-19

[Draft PR #34](https://github.com/shlomoglik/hea-dogs-hotel/pull/34) · `feature-shared-form-controls` · [checks](https://github.com/shlomoglik/hea-dogs-hotel/pull/34/checks). Base master `8d317081e9b68e8c5f6f7f0b7ddca5635afe75b3`.

Reused the shared choice and stay picker UI for customer/staff status filters, staff gender/range filters, customer dog history, restriction mode/date, report date range, exception date and opening-hour clocks. Staff dates allow historical days; original booking limits, codes, optional fields, APIs and validators stay intact. Dog names remain dynamic. Existing custom styled radio groups and native consent/dog checkboxes keep their semantics; free text is not converted into an invented choice list.

Updated browser coverage for custom options, historical date application, invalid filter text and opening-hour clocks. [CI at `7c4534a`](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50530737424) passed type-check, lint (one warning), unit tests, migration dry run, both builds and staging offline checks. Emulator tests: 74 passed, 2 failed (Hebrew and English realtime tests used `toHaveValue` on a non-native MUI combobox). Changed the assertion to the selected translated label without removing the filter persistence or realtime assertions, and reordered the shared date field declarations to remove the lint warning. New head requires CI confirmation; no local execution, live writes or deployment.

# Intake audit and onboarding · 2026-12-19

[Draft #24](https://github.com/shlomoglik/hea-dogs-hotel/pull/24) · `dev-booking-field-audit` · [#9](https://github.com/shlomoglik/hea-dogs-hotel/issues/9) · [Head checks](https://github.com/shlomoglik/hea-dogs-hotel/pull/24/checks)

**Start with the [sanitized booking form crosswalk](docs/booking-fields.md).** It separates the verified blank form from HEA’s screens, server validation, saved snapshots and the current and historical migration layouts. Read the [workflow map](REQUIREMENTS.md), [acceptance checks](ACCEPTANCE.md) and [local setup](AGENTS.md). Use only synthetic fixtures and loopback emulators. No responses, raw links, real terms or customer data.

**Already on master** · [#22](https://github.com/shlomoglik/hea-dogs-hotel/pull/22) at `0f9eebe` added [synthetic migration and guarded rollback](docs/migration.md), including separate feeding frequency, amount and treats. [#23](https://github.com/shlomoglik/hea-dogs-hotel/pull/23) at `2aedd68` added an [emulator-only MCP draft flow](docs/mcp-emulator.md). Do not replay either. Real source parity and [cutover](docs/cutover.md) remain unverified.

**Next for #9** · Keep the PR in draft. Review the [owner decisions](docs/booking-fields.md#decisions-before-changing-behavior) before changing validation. Resolve ID collection, access and retention, behavior per dog or per stay, incomplete dog details, medication wording, unknown same-day times and the [#15 consent policy](https://github.com/shlomoglik/hea-dogs-hotel/issues/15) by language. The form uses a required checkbox. Preserve [existing evidence](docs/agreements.md) without inferring consent from legacy records.

**Separate work** · [#25](https://github.com/shlomoglik/hea-dogs-hotel/pull/25) covers booking date and time controls and [#26](https://github.com/shlomoglik/hea-dogs-hotel/pull/26) covers the dog profile choice. [#27](https://github.com/shlomoglik/hea-dogs-hotel/pull/27) covers manager settings for [#8 opening hours](https://github.com/shlomoglik/hea-dogs-hotel/issues/8), including appointment-only windows. Applying hours in the picker, submission or approval is future work. Existing date restrictions still apply. [#20](https://github.com/shlomoglik/hea-dogs-hotel/issues/20) is research on editable WhatsApp drafts in both directions. No messaging implementation or sends.

**Evidence** · The [intake tests](tests/e2e/intake.e2e.ts) open a synthetic draft from `/`, submit and reopen it in Hebrew on mobile and English on desktop. [Original CI](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50267284756) and [CI after syncing master](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50429740416) both passed these cases. At `73338d7a34efb4cb3f39df0af47d59aa8e809b21` the [workflow](.github/workflows/boarding.yml) passed type-check, lint, the migration dry run, both builds, 38 unit tests, 3 offline checks and 42 emulator tests. Reproduce the browser checks with `npm run build:demo` followed by `npm run test:emulator`. For later commits, compare `git rev-parse HEAD` with the checked-out SHA in the PR run and its `revision.txt`.
# Booking dates and times · 2026-12-18 14:27 UTC

[PR #25](https://github.com/shlomoglik/hea-dogs-hotel/pull/25) · `feature-booking-date-time` on master `2aedd68702604d63805a1ef66086c81dc8cca0fa` after merged #22 and #23. [Interaction guide](docs/booking-date-time.md) · [Acceptance](ACCEPTANCE.md). Usage reset unknown.

**A–H pass with synthetic fixtures** · Verified `c965f2ff5cd45855fc5d38aa2cba3795e99da427` locally and in [Boarding checks](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50314549013). Node 22, Java 21 and `HEA_CHROMIUM=/usr/bin/chromium`. Ran `npm run migration:dry-run` (12 inputs, 6 eligible, 1 excluded, 5 exceptions, 0 writes), `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (41), `npm run build`, `npm run test:staging:offline` (3), `npm run build:demo` and `npm run test:emulator` (44).

**#11 booking only** · From `/`, checked Hebrew RTL and English LTR at 390 × 844 and 1360 × 920. Typed and selected times keep minute precision. Keyboard, touch, focus return, cancellation, field errors, locale switches and draft reload passed. Four baseline views captured on master. [CI evidence](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50314549013/artifacts/17235018671) includes 24 booking images (including compact and rotated views) within 104 distinct screenshots, the revision and reconciliation summary.

**I partial** · [Recovery and release gates](docs/cutover.md). No physical phones, other engines, screen readers, hosted checks, real sources, approved terms, backup restore, deployment or cutover.

**Next** · Confirm the checkpoint head and CI in the PR before review. Keep #11 dropdowns and other forms separate from #8 hours. [#24](https://github.com/shlomoglik/hea-dogs-hotel/pull/24) remains an independent draft pending #9 owner decisions. #16 has independent local dog create and update scopes in this branch. See the [MCP harness and verification](docs/mcp-emulator.md). External clients and hosted account linking remain gated. #18 research is in draft #19. Continue #13, #14, #15, #10, #12 and #17 as dependencies allow. #20 remains research only. No outbound messages.

# Staging rollout reference identity · #87 follow-up

The December 30 Staging runtime preflight passed and the Firebase CLI created the rollout, but [post-rollout verification](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/52823206860/job/163514057496) rejected a READY exact-SHA build with 100% traffic. An owner read-only check confirmed the matching rollout was SUCCEEDED. Traffic and rollout APIs used numeric project and project-ID variants respectively. The fix validates both resource references against the verified project aliases, exact location/backend/build and uses bounded pagination. It does not weaken READY, SHA, 100% traffic or rollout-state checks. Synthetic regressions include both the observed alias mismatch and negative foreign-project/region/backend/build cases, terminal failures and multiple pages. Full CI remains the release gate; no hosted writes or additional IAM changes.
