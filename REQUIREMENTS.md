# HEA Dogs Hotel workflow map

Baseline is master at ae20d406909260484c88ae7bc92f44c448864203. The existing Next.js Pages Router, React, TypeScript, Material UI, Firebase Auth and Firestore app is the starting point. Work on feature branches. No release or data movement is authorized.

| Workflow | Baseline | Target and source evidence |
| --- | --- | --- |
| Sign in and profile | Email/password, cookie mirroring, scattered labels, forced Hebrew. Profile update accepts arbitrary Auth fields. | Keep email sign-in and registration. Verify identity at the server. Save editable contact details independently of access. Detect he/en, default he and switch direction without losing input. |
| Dogs and requests | Per-account dogs and invitations, draft forms and a customer status API. Client SDK writes from server conflict with expired rules. Owner identifier overloaded as UID. | Select one or more owned dogs. Preserve string identifiers, contact, dog details, dates, local times and original notes. Submit for review. Only staff can decide. Reopen by existing links. |
| Operations | Admin allowlist, unscoped browser listeners after API calls, free status selection. Users and settings are placeholders. | Use server-scoped reads, guarded state transitions, stale-write protection, searchable profiles and history, staff-only notes, daily care, occupancy, exceptions and settings. |
| Calendar | No staff calendar. | The date search includes both boundary dates, with status and sex filters. Count approved arrivals and departures on their respective dates. Overnight counts include arrival and exclude departure. Distinguish reservations, dogs, scheduled stays and actual check-ins. Support contained ranges and upcoming starts. |
| Exceptions | No restrictions. | A separate date list has date validation and weekday derivation. Its effect on stays crossing a flagged date is unclear. Make advisory and enforced modes explicit. Recheck at decision time. |
| Agreements | No version record. | Preserve reference metadata and acknowledgement evidence separately. Pin immutable, approved content by language and version. No assumed approval, translation or retroactive consent. |
| Migration | No importer. | Current and historic layouts share identity/contact, arrival/departure with time, pet detail and status. They differ in care, notes, agreement and document columns. Preserve historical feeding, frequency, amount, treats and grooming. Resolve open, approved, hotel-declined and owner-cancelled outcomes explicitly. Quarantine ambiguity. |

The [booking field audit](docs/booking-fields.md) compares the verified blank form with app requirements and both migration layouts. It records where collection policy needs owner review.

## Boundaries

Structural observations were made with read-only, bounded metadata, header, formula and validation checks. Do not persist extracts, links, credentials or personal data in this repository or test artifacts. Grid size is not a count of reservations. A timestamp alone is not proof of identity. No verified mapping from source people to Auth UIDs, approved legal copy, external form automation or document access entitlement is available.

Use Asia/Jerusalem for operational days and times and ILS for monetary values. No inferred capacity, prices, financial actions, cancellation terms, real notifications or automatic document sharing. Retain the existing business system as authoritative pending separate, explicit sign-off on any staging, deployment, migration, permissions and cutover.

Implementation evidence is tracked in [acceptance](ACCEPTANCE.md) and [the current checkpoint](TASKS.md). See the [access audit](docs/firestore-access.md), [agreement contract](docs/agreements.md), [mapping and exceptions](docs/migration.md) and [release procedure](docs/cutover.md).

### Staff operations (#68)

In Jerusalem, outstanding arrivals and pickups include overdue work. Presence follows active check-in even outside the plan. Tonight requires both check-in and a planned night. Future dates use active approved plans. Historical counts require ordered recorded movements, including an open check-in for an active stay. Unverified plans stay separate. Reports and restrictions retain their planned boundaries.
