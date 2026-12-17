# Reservation migration

This is a dry-run planner and a fixed synthetic Firebase Emulator rehearsal. No live importer, external document fetcher or permission change is included. [Release gates and rollback](cutover.md) remain mandatory before any separately authorized real work.

## Inputs and review

Use `npm run migration:dry-run` from the repository root. It operates offline on the generated example in [fixture.ts](../scripts/migration/fixture.ts), writes nothing and prints aggregate counts. The only optional argument is `--stdin` for an in-memory JSON contract. Do not use private input here. Supply only generated test data to agents and CI. The code has no source workbook ID, authentication mechanism, export path or write option. It rejects unknown arguments and invalid top-level contracts with exit 1. External input with exceptions exits 2. The built-in example deliberately contains exceptions.

The [schema](../scripts/migration/source.ts) requires a reviewed mapping. Every row must appear in the input, including reviewed exclusions. Every source cell is a string, including empty strings and identifiers beginning with zero. Preserve the original text and display formatting before any numeric coercion. Normalize dates and time formats privately without inventing missing values. Retain the original export and an auditable crosswalk for that transformation.

- `asOf` is the agreed Israeli partition date. A historical record ending on or after it needs review, as does an active current request that ended before it.
- `codes.status` maps reviewed source values exactly to `open`, `approved`, `hotel_declined` or `owner_cancelled`. These map to `send_for_confirmation`, `confirmed`, `declined` and `canceled`. `codes.gender` maps to existing pet sex codes. No guessing, translation or fuzzy match resolves an unknown value.
- `people` binds a reviewed person key to exactly one verified Auth UID and email, plus an explicit `profileRow` source ID. `dogs` binds the dog's reviewed key to its person, per-account dog ID and profile row. A telephone, name, timestamp, legal identifier or email is insufficient to establish ownership. The planner checks agreement with the mappings and quarantines conflicts. It cannot validate real Auth ownership.
- `rows` has a stable, globally unique `sourceId`, a `layout`, reviewed `person` and `dog` keys, and the exact-width `cells` array. Stable source IDs must come from a private, maintained mapping. Row positions, timestamps and content hashes alone are unsuitable. A reviewed `exclude` must be `outside_scope`, `reviewed_duplicate` or `empty`. The latter requires all cells blank.
- Each source row describes a single pet. Multi-dog requests in the app remain supported. Do not group source rows into one stay without separate evidence. Duplicate source keys and possible duplicate stays for one pet and interval go to review. If a chosen profile row is ineligible, dependent records also go to review. The planner never substitutes the last row seen.

## Layout coverage

The mapping is structural. It uses bounded schema, validation and formula observations. No operational values or source URLs are stored here.

| Columns | Current, 19 cells | Historical, 30 cells |
| --- | --- | --- |
| A–F | Submission timestamp, status, contact name, identifier, telephone, email | Same |
| G–J | Arrival date and time, departure date and time | Same |
| K–O | Dog name, sex, breed, age and appearance | Same |
| P–S | Original notes, agreement indication, document and edit references | Feeding, frequency, amount, treats |
| T–W | — | Notes, legacy indication, grooming instruction and grooming indication |
| X–AD | — | Document, unclassified value, auxiliary reference, three unclassified values and edit reference |

Dates accept ISO calendar dates or explicit day/month/year. Times accept a 24-hour clock with minute precision and optional zero seconds. Blank multi-day times stay unknown. Submission timestamps include a date, time and optional seconds. Conversions use `Asia/Jerusalem`. Invalid or repeated local times need review. The source timestamp is the submission time. No new approval, check-in, payment or consent timestamp is manufactured.

A booking gets a deterministic ID derived from its source key, a status code, an immutable snapshot of care and contact at that stay, its original notes, and the mapped UID. A customer and dog profile are built only from the chosen profile rows. Historical stays remain searchable with their original status. They cannot be approved, checked in or checked out as new work. The source history has no invented status events. Legacy agreement and grooming indications are preserved privately and grant no consent.

Private provenance stores the source ID, original cells, layout, mapped person and dog keys, local-to-UTC conversions and opaque references, including auxiliary columns whose meaning is unconfirmed. These records are not returned by customer or staff booking APIs. The migration does not fetch, publish, copy or grant access to any linked document.

## Synthetic reconciliation

| Layout | Input | Eligible | Explicitly excluded | Exception |
| --- | ---: | ---: | ---: | ---: |
| Current | 5 | 3 | 0 | 2 |
| Historical | 7 | 3 | 1 | 3 |
| Total | 12 | 6 | 1 | 5 |

The eligible records cover two people, three dogs, six stays and fifteen opaque references. Status counts are two pending, two approved, one declined and one owner cancellation. One exclusion is outside scope. The five exceptions are a missing binding, an invalid local clock time, an unknown status and two possible duplicates. Each row has a single in-memory decision and its ordinal for private review. The CLI prints counts only.

A real reconciliation also needs approved source row counts, actual mappings, document access review, explicit resolution or disposition for every exception, counts by period and status, sign-off on legacy restrictions and check-in semantics, and scale testing. This fixture proves the implemented contract only. It does not demonstrate migration parity or a live backup.
