# Public CI correction · 2026-12-30 UTC

HEA uses free standard GitHub-hosted runners as a public repository. Earlier local notes about waiting for the private repository's Actions quota are historical and do not apply to HEA. Production and Staging deployment gates remain unchanged.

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
