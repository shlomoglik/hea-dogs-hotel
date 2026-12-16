# Acceptance and evidence

Every workflow applies in Hebrew (RTL) and English (LTR) using synthetic identities. The checkpoint in TASKS.md tracks execution.

| ID | Required observable result | Proof |
| --- | --- | --- |
| A | The original root entry opens sign-in. Customer saves a dog, creates a pending request, staff approves and customer sees approval after reopening. | Firebase Auth and Firestore emulators, production Next server, browser in both languages. |
| B | Another account cannot read or change data. A customer cannot approve, claim another owner, set roles or impersonate a dog. Staff-only operations require server authorization. | Direct API and datastore integration checks with independent sessions. |
| C | Locale detection and fallback, saved preference, localized validation, status, dates and notifications work. Form values survive direction changes. No empty or missing strings. | Catalog tests and desktop/mobile browser screenshots with loading settled. |
| D | Prevent invalid, reversed and non-existent dates/times. Staff can see overlapping stays, daily arrivals, exits, occupancy, restricted dates and alerts. Conflicting decisions cannot both succeed. | Date boundary tests, emulator races and calendar walkthrough. |
| E | Staff can check in/out, inspect care instructions on mobile, search people and dogs, track multi-dog stays, history and notes, use reports and control authorized settings. | Both-locale UI and access tests. |
| F | Only approved versions are eligible. Record the precise language/version acknowledged. No unapproved text or fake consent. | Synthetic version fixture and negative tests. |
| G | Both source layouts dry-run first. Classify every input exactly once. Retain IDs, references, text, Israeli times and leading zeros. Protect ambiguous duplicates. Repeat without changes and roll back in isolation. | Synthetic fixtures, reconciliation and emulator rehearsal. |
| H | Lint, type-check, unit, integration, production build and browser checks are reproducible on the reviewed revision. | Exact commands, SHA, PR and CI status. |
| I | Staging, backup, cutover, verification and rollback are documented. No real data or live operations. | Runbook, explicit unresolved gates and local rehearsal. |
