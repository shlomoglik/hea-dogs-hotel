# Staging, backup, cutover and rollback

**Current decision** · The owner's existing booking system remains authoritative. Only disposable local emulators have been exercised. The owner has approved the target CI/CD policy documented in [docs/cicd.md](cicd.md) (automatic Staging after CI on `master`, owner-approved Production promotion, keyless WIF), but all cloud deployment workflows remain disabled until owner bootstrap and Production readiness gates are completed. There is no approval for a live or staging deployment, production login, real export, import, publication, permission change, outbound message, cutover or merge. The following release procedure describes the gates for a separately authorized operator.

## Rehearse locally now

Use the [locked local setup](../README.md). No real data, documents, API keys, private credentials or hosted Firebase project belong in this environment.

```sh
npm run migration:dry-run
npm run type-check
npm run lint
npm test -- --runInBand
npm run build
npm run test:staging:offline
npm run build:demo
HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator
```

On a machine with the matching Playwright Chromium installed, omit the executable override. The emulator command starts a production Next server on loopback and the isolated Auth and Firestore pair. [The migration test](../tests/e2e/migration.e2e.ts) obtains the reviewed dry-run fingerprint for the built-in synthetic data. It rejects a stale fingerprint and a conflicting profile. In a single Firestore transaction it creates two profiles, three dogs, six bookings, six private source records and one receipt. Repeat execution verifies content and ownership and produces zero writes. The rehearsal checks both customer sessions, private document denials, historical care in the actual app in both languages and denied changes to archived status.

The rehearsal separately changes the receipt, modifies a fixture dog and appends a test note. Each guard must stop rollback before deleting any record. The test reverts only its own probes with document update-time preconditions, then verifies removal of the 18 imported documents, a second rollback with zero writes, and unchanged contents and write time of a separate control booking. It never deletes Auth accounts or clears a collection or database. Emulator shutdown discards temporary state.

The fixed writer accepts only the internal fixture and the exact demo project with both loopback hosts. It has no production target. Its transaction is bounded to the small exercise. Do not disable the guards or generalize this command into a production importer.

## Gates for an isolated staging release

1. **Authorization and isolation** · Obtain separate approval for the target, personnel, retention policy, operating costs and actions. Use a dedicated isolated project with no production permissions, storage, mail, live forms, external hooks or customer accounts. Start with generated examples only. Record the authorized project alias privately. Stop for an unexpected identity or target.
2. **Code and access** · Pin the complete reviewed Git SHA, lockfile, build environment and prior known-good version. Verify all checks on the exact commit under review. Compare hosted rule metadata separately with authorized read-only access as described in [the Firestore audit](firestore-access.md). Verify all clients depend on the guarded server API before any separately approved rule publication. Review server IAM, roles, token revocation, indexes, regions, retention and handling of identifiers. No public admin configuration, server secrets or emulator endpoints in a hosted browser. Keep outbound integrations disabled.
3. **Application trial** · With an approved staging build, exercise the root sign-in and registration, profiles, dogs, drafts, approval, concurrent decisions, denial paths and reopening on desktop and phone in both languages. Check date boundaries and DST in Asia/Jerusalem, notes, overnight counts, changed care, historical statuses, agreements and admin-only controls. Measure cold starts, memory, Firestore reads and query limits at expected volume. The staff client currently loads the authorized result set in batches for search and totals. Establish acceptable limits or implement server-side search and aggregation before real scale.
4. **Business review** · Confirm the meaning of date flags and which dates to mark, current versus historical eligibility, capacity and alert policy, prices and payment scope, owner cancellations and operational times with the owner. No limit or automatic charge applies here. Obtain independent legal approval per language and a documented requirement for acknowledgement. Confirm whether any prior forms, agreements, document permissions or automations need to survive and how to prevent double processing. Do not treat absent evidence as permission.
5. **Data trial** · Require separate authorization and a private, reviewed extraction and reconciliation tool before real input. Establish stable source IDs, exact string exports, approved dictionaries, verified UID and pet bindings, profile row selections and document entitlements. See [the mapping contract](migration.md). A real writer must be independently reviewed for bounded batches, resumability, version preconditions, per-run ownership receipts, exception handling, reference permissions and rollback across every related collection. This repository supplies only the offline planner and synthetic rehearsal.

## Backup and go/no-go

- Assign an operator, owner approver, rollback lead and an agreed decision window. Establish acceptable downtime and data-loss bounds. Require a tested recovery point. Keep an audit of decisions without identifying values in tickets or logs.
- With separate approval, preserve an immutable, access-controlled copy of the source workbook, formulas, validation, forms, referenced document inventory, access metadata, exact exports, mapping versions and count manifests. Record private checksums. Preserve the prior app release, server configuration references, indexes and active ruleset identifiers. Take approved backups of the destination database, Auth mappings and any dependent storage. An export of one service does not back up the others.
- Restore copies in an approved isolated environment and compare checksums and counts. Prove that the old service can be resumed and that a delta since the recovery point can be reconciled. Stop if backup or restore is incomplete, any cross-account read succeeds, a binding is ambiguous, a required approval is missing or counts disagree.
- Have the owner review the grouped dry-run totals and resolve every exception or formally identify its disposition. Require `input = migrated + explicitly excluded + exceptions` per layout, status and period. Compare unique customers, pets, stay dates, original text, document references, agreement evidence and local times independently. No live switch follows from a green test.

## Authorized switch only

1. Keep a single writer. At an agreed freeze point, pause intake to the old system using its approved procedure. Record the last accepted event, queue late changes privately and take the final verified backup. Run the final dry run and compare its fingerprint and deltas with the approved manifest.
2. If specifically authorized, use the separately reviewed private writer against the approved destination. Reject any destination drift. Reconcile after each bounded batch and again after the final delta. Keep receipts, per-document before/after versions and the reviewed exclusion list in protected storage. Leave the destination closed to customers during verification.
3. Verify the candidate release and access controls with isolated synthetic probes. Require the owner to sign off on grouped counts, affected date rules, access, current dogs and future arrivals. Only an explicitly approved switch can make the new app authoritative. Record the switch time, preserve the legacy system read-only and enable any individual integration only after separate authorization and deduplication testing.
4. Track sanitized access failures, errors, exceptional queue counts, conflicting statuses and discrepancies. Stop on suspected leakage, lost changes, wrong ownership, duplicate processing or unreconciled counts. No automatic customer communications.

## Recovery after an approved switch

- Stop new writes and external processing. Preserve a fresh recovery snapshot, receipts, logs and a private journal of post-switch changes. Identify which system accepted each change. Keep one source of truth throughout the incident.
- Before any new destination writes, revert the application release and routing under the agreed recovery procedure. For a data rollback, remove only manifest-owned, unchanged records and known descendants, in reverse dependency order with version preconditions. Restore pre-existing records only from verified before-images. Stop on a changed receipt, new child or edited record. Never issue a blanket database delete or overwrite.
- After new writes, preserve and reconcile each delta into the chosen recovery system before resuming it. Use the verified backup in isolation if required. Recheck access, counts, upcoming stays, staff notes, agreement evidence and integrations. Obtain explicit owner approval before reopening intake and record the incident and final authoritative system. Retain or dispose of private copies only under the approved retention policy.
