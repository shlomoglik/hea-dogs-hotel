# Acceptance and evidence

Every workflow applies in Hebrew (RTL) and English (LTR) using synthetic identities. The checkpoint in TASKS.md tracks execution.

| ID | Required observable result | Proof |
| --- | --- | --- |
| A | The original root entry opens sign-in. Customer saves a dog, creates a pending request, staff approves and customer sees approval after reopening. | Firebase Auth and Firestore emulators, production Next server, browser in both languages. |
| B | Another account cannot read or change data. A customer cannot approve, claim another owner, set roles or impersonate a dog. Staff-only operations require server authorization. | Direct API and datastore integration checks with independent sessions. |
| C | Locale detection and fallback, saved preference, localized validation, status, dates and notifications work. Form values survive direction changes. No empty or missing strings. | Catalog tests and desktop/mobile browser screenshots with loading settled. |
| D | Prevent invalid, reversed and non-existent dates/times. Staff can see overlapping stays, daily arrivals, exits, occupancy, restricted dates and alerts. Conflicting decisions cannot both succeed. | Date boundary tests, emulator races and calendar walkthrough. |
| E | Staff can check in/out, inspect care instructions on mobile, search people and dogs, track multi-dog stays, history and notes, use reports and control authorized settings. | Both-locale UI and access tests. |
| F | Managers draft privately. Only explicitly authorized managers activate versions or change the acknowledgement requirement. Record the actor, time and before/after state. Reopen the exact language and version acknowledged. Identify missing evidence without backfilling it. | [Management and audit](tests/e2e/terms.e2e.ts), [legacy records](tests/e2e/migration.e2e.ts) and [rollout gate](docs/agreements.md#verification-and-real-policy-gate) in the local demo. |
| G | Both source layouts dry-run first. Classify every input exactly once. Retain IDs, references, text, Israeli times and leading zeros. Protect ambiguous duplicates. Repeat without changes and roll back in isolation. | Synthetic fixtures, reconciliation and emulator rehearsal. |
| H | Lint, type-check, unit, integration, production build and browser checks are reproducible on the reviewed revision. | Exact commands, SHA, PR and CI status. |
| I | Staging, backup, cutover, verification and rollback are documented. No real data or live operations. | Runbook, explicit unresolved gates and local rehearsal. |

## Coverage on the synthetic stack

| ID | Evidence | Remaining boundary |
| --- | --- | --- |
| A | [Root booking](tests/e2e/booking.e2e.ts), [registration and draft](tests/e2e/drafts.e2e.ts) and [live review](tests/e2e/realtime.e2e.ts) with two open sessions, focus refresh blocked and missed changes reconciled on reconnect | No hosted accounts or messages |
| B | [Record rules](tests/e2e/firestore.e2e.ts), [marker permissions](tests/e2e/booking-signals.e2e.ts), [ownership and races](tests/e2e/access.e2e.ts) and [access audit](docs/firestore-access.md) | Hosted rules and IAM unverified |
| C | [Catalog tests](src/lib/boarding/catalog.test.ts), saved language after reload, preserved drafts and localized errors, Chromium at 390 × 844 and 1360 × 920 | Physical phones and other browser engines unverified |
| D | [Dates](src/lib/boarding/dates.test.ts), [occupancy and ranges](src/lib/boarding/calendar.test.ts), [restrictions](tests/e2e/restrictions.e2e.ts) and competing approvals | No assumed capacity or mandatory restriction policy |
| E | [Staff desk](tests/e2e/operations.e2e.ts) covers check-in/out, alerts, directory and history, care revisions, private notes, admin controls, reports and 101-dog pagination. [Opening hours](tests/e2e/hours.e2e.ts) and [manager access](tests/e2e/hours-access.e2e.ts) cover weekly schedules, date exceptions and stale edits | Real volume and operational review pending |
| F | [Agreement tests](tests/e2e/agreements.e2e.ts) and [approval contract](docs/agreements.md) | Owner approval of legal copy and any mandatory policy pending |
| G | [Planner tests](scripts/migration/plan.test.ts), [reconciliation](docs/migration.md) and [emulator exercise](tests/e2e/migration.e2e.ts) | No private export, real identity resolution or bulk writer tested |
| H | [Head checks](.github/workflows/boarding.yml), [commands](README.md) and [checkpoint](TASKS.md) | Local and CI builds only |
| I | [Release and rollback runbook](docs/cutover.md) and isolated rehearsal | No actual backup, staging deployment, restore or cutover |

### Booking email evidence for A, B and C

The [root flow](tests/e2e/booking.e2e.ts) checks separate pending and approved emails, authenticated links and retry after losing a successful response on mobile. [Emulator tests](tests/e2e/email.e2e.ts) check recipient eligibility, denied access, draft exclusion, concurrent retries and failure recovery. Review the [Hebrew and English previews](docs/booking-email.md) in both viewports. Evidence covers only the fake transport.

### Review history

[Booking and access](https://github.com/shlomoglik/hea-dogs-hotel/pull/1), [staff operations](https://github.com/shlomoglik/hea-dogs-hotel/pull/5), [Staging isolation](https://github.com/shlomoglik/hea-dogs-hotel/pull/6) and [agreement evidence](https://github.com/shlomoglik/hea-dogs-hotel/pull/7) are on master. This branch reconciles the synthetic rehearsal from [#4](https://github.com/shlomoglik/hea-dogs-hotel/pull/4) on that base. See [the checkpoint](TASKS.md) for the reviewed revision. No review status authorizes a release.
