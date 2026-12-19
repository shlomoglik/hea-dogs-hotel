# Firestore access boundary

## What was audited

On baseline `ae20d40`, the checked-in wildcard rule used a date cutoff of 2024-12-31. After that cutoff, this ruleset denies client reads and writes regardless of sign-in. Baseline dog and invitation listeners, staff collection-group listeners, the global users listener and several API writes used the Web SDK. A successful staff API check cannot grant the subsequent Web SDK query any special privileges. Other routes used the Admin SDK, including the former account-cloning endpoint. That endpoint and the cookie debugging routes were removed.

The proposed app uses the browser SDK for Auth. The browser sends the Firebase ID token as a bearer token to the Next API. The server verifies the token, checks revocation, derives roles from server-only UID allowlists and uses the authenticated UID for customer document paths. Dog IDs are resolved within that workspace. Request input uses strict schemas, and a profile cannot grant roles. Decisions check the current state and revision inside a transaction. Staff operations require the staff or administrator role. Administrator-only endpoints check the narrower role.

Rules in `firestore.rules` explicitly deny all browser database access. The emulator loads that file via `firebase.json`. Server libraries bypass Firestore Security Rules, so each API path must enforce its own authorization. [Firebase access model](https://firebase.google.com/docs/firestore/security/get-started)

| Actor | Direct Firestore | Next API |
| --- | --- | --- |
| Anonymous | Denied | Authentication required |
| Customer | Denied, including own documents | Own workspace, no status elevation |
| Staff | Denied | Authorized booking and operations routes, no administrator settings |
| Administrator | Denied | Authorized operational and administrator routes |

## Reproduce without customer data

The [booking terms tests](../tests/e2e/terms.e2e.ts) add two admin API routes to the record checks below. They deny anonymous, customer and staff access, check manager and publisher permissions separately, and verify 30 direct Firestore read/write denials on draft, audit and version documents. The server requires a separate local publisher grant on top of the admin role for both activation and policy changes. See the [agreement contract](agreements.md#authority-and-storage).

### Original record checks

Run `npm run build:demo` followed by `npm run test:emulator` with Chromium installed. See [local setup](../README.md). The suite asserts both loopback hosts and the demo project before generating any accounts. In `tests/e2e/firestore.e2e.ts` unprivileged REST reads, lists and writes go to the emulator with ordinary test ID tokens or no token. The same test then verifies authenticated customer and staff operations through Next. `tests/e2e/access.e2e.ts` covers cross-account writes, ID validation and racing approvals.

The final suite checks unauthenticated requests for all 23 Next API routes and 21 direct Firestore operations across each of five identities (105 denials). This includes private notes, date restrictions, legal text and import receipts. Separate tests exercise read-only administrator agreement status, customer-safe date projections and blocked access to private provenance. The migration rehearsal creates two additional direct read denials against an existing source record. No application endpoint exposes the source records.

## Hosted comparison remains separate

Source code and emulator results cannot establish what is active in a hosted project. No authorized hosted Firebase Rules reader was available for this review. The [Staging preflight](staging.md) checks the default database and reads the released ruleset for the isolated Staging project only. With approved read-only credentials, a release owner can use [releases.get](https://firebase.google.com/docs/reference/rules/rest/v1/projects.releases/get) for the intended Firestore database, then [rulesets.get](https://firebase.google.com/docs/reference/rules/rest/v1/projects.rulesets/get) for that release's ruleset. Compare the active source and the candidate privately. Record only the comparison outcome, time and candidate commit here. Do not inspect documents, change IAM, publish rules or weaken the local rules to make a test pass. Check any other authorized clients before a future release.
