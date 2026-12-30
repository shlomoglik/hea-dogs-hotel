# Local MCP security and regression review

Reviewed master `d93f90e37637ff118312386efa3b5c4a391ecb21` through `38e4a7961c415250126762027518958a663b734f`. Implementation under retest is `7d79fd55f96d022e74e8dab0787000945548b8b1`. This review covers the synthetic emulator and application changes in that range.

## High severity · stale unverified sessions could authorize a client

The three management routes originally required a signed-in account. The server looked up the current account's mailbox verification status but accepted an ID token issued before that verification. In the Auth Emulator a password session held such a token, then another action marked the account verified. The old session could claim a handoff, list connections and allow a scope. All three requests returned HTTP 200 on the reviewed branch. This violated the verified-session requirement even though UID and address matched.

The fix requires both a verified email claim on the presented customer token and the existing live account checks. Only the MCP management routes use the new access level. The regression in [mcp-handoff.e2e.ts](../tests/e2e/mcp-handoff.e2e.ts) checks stale claim, list, allow and revoke, unchanged metadata, denial at the MCP transport, and a simultaneous double claim by a fresh verified session. A single transaction may win the claim.

## Other boundaries reviewed

- The existing booking form delegates its edit transaction to the shared command. It retains the revision, draft state, archive, date, agreement, owned-dog, handoff-hour and submission checks. MCP accepts a strict partial draft schema. The owner comes from the authorized actor. Receipt and edit share an owner-scoped transaction. The patch path skips submission history, review notifications and mail.
- The handoff returns to fixed HEA paths. Only a validated opaque request ID is kept in tab storage. Existing accounts are pinned to the original UID. The browser receives connection metadata, while the trusted local client holds an independent bearer credential. A claim creates a pending record. The user chooses a subset of scopes and grants permission separately.
- Role and account checks repeat on tool requests. Token expiry and revoked state prevent future requests. Commands already authorized and dispatched can finish. The older in-process fixture issuer remains a trusted test helper. It has no HTTP minting route.
- The opt-in, exact demo project and loopback host checks guard management. Normal sign-in has no handoff flag. The email callback uses the existing Firebase mechanism and fixed routing. No new identity provider, hosted permissions or Firestore rules were introduced.

## Residual risks and evidence limits

- **Medium for wider use.** The local client and emulators share a trusted machine. A local process with emulator access can access synthetic mailbox actions. Inspector's CLI header argument may be visible to other processes on that machine. Only disposable synthetic grants belong in this setup.
- **Low for this prototype.** A pending handoff identifier may remain in session storage after an abandoned flow. The identifier alone cannot activate access. Multiple requests for the single fixture client may look similar. Confirm the exact request and client identity in a future onboarding design.
- No live mailbox, hosted OAuth, provider account, external ingress, IAM, or deployment was tested. The [local setup](mcp-inspector.md) describes the scope of the client tests.

## Independent client check

Installed the official `@modelcontextprotocol/inspector@2.21.0` in a temporary memory-backed directory using `npm install --prefix "$trial_dir" --cache "$trial_dir/cache" --ignore-scripts --no-audit --no-fund --save-exact @modelcontextprotocol/inspector@2.21.0`. The disk-only attempt in the previous checkpoint had exhausted available space. This installation succeeded and was removed after testing.

An isolated local probe used a fresh synthetic verified customer and a five-minute `dogs:read` grant with the existing adapter. It invoked `node "$trial_dir/node_modules/.bin/mcp-inspector" --cli "$resource" --transport http --method tools/list` and then `--method tools/call --tool-name list_my_dogs`, supplying the temporary Bearer header privately in the child process. Both calls initialized and sent `2025-11-25` on subsequent requests. Discovery returned only `list_my_dogs` and the call returned an empty dog list for the new customer. The fixture removed its account and shut down the adapter. This proves discovery and one scoped read with Inspector 2.21.0. Draft writes and denials were exercised by the separate Inspector CLI 1.0.10 regression. The 2026-07-28 protocol and hosted OAuth remain unverified.

## Regression results

Implementation `7d79fd55f96d022e74e8dab0787000945548b8b1` passed `npm run build:demo`, `npm run type-check`, `npm run lint`, and `npm test -- --runInBand` with 23 suites and 178 tests. With system Chromium, `npm run test:mcp` passed all 17 tests including Inspector CLI 1.0.10. This confirms HTTP 403 for the old token and one HTTP 200 plus one HTTP 409 for concurrent claims by a verified session.

The full clean `npm run test:emulator` run completed in 13 minutes with 117 passing and 7 skipped. The seven skips were the six opt-in MCP browser tests and one independently configured Inspector test, all covered by the dedicated MCP run. Ordinary password, Google and email-link workflows, account uniqueness, staff boundaries, and bookings passed. With the opt-in unset, both connection pages and the list, change and handoff APIs returned 404.

## Dashboard entry

The customer dashboard on both `/` and `/app` now has a **Connect my agent** action when the existing local emulator opt-in is enabled. The action opens the same permissions and revocation page used by handoff, with instructions for returning and first-time customers. The customer can review a pending connection without activating it. The server still requires a current verified customer token and an explicit selection and consent. Staff cannot open the permission list. The button is absent in the default configuration.

The app implementation at `902c8d16706327cb14f7518f1029b753264b4a5d` passed demo build, type-check, lint and 178 unit tests. The initial MCP run passed 17 tests and hit a strict locator error because Next's route announcer also has the alert role. The change at `9079ab48b70ad4fa3ee7aad2a329d8c5ca3828c9` adjusts only that locator. The full `npm run test:mcp` retry passed all 18 tests at that revision using system Chromium and standalone Inspector 1.0.10. The browser captures are `.local/screenshots/mcp-dashboard-cta-he.png` at 390 × 844 and `.local/screenshots/mcp-dashboard-cta-en.png` at 1360 × 920.

A clean default-off emulator run on `9079ab48b70ad4fa3ee7aad2a329d8c5ca3828c9` passed 14 tests with three expected skips for the opt-in-only lifecycle cases. The runner used the standard demo Auth, Firestore and Storage setup with the Playwright selection `playwright test mcp-connections.e2e.ts booking.e2e.ts sign-in-methods.e2e.ts`. Playwright also matched the weekend booking file. This covered all five default-off route checks, CTA absence on both dashboard paths, ordinary booking and staff approval, Google and email authentication, and single-account behavior after the dashboard change. The complete broad run above applies to the security fix before the dashboard change.
