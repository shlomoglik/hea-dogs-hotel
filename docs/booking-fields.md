# What the booking form collects

[Issue #9](https://github.com/shlomoglik/hea-dogs-hotel/issues/9) · [Synthetic migration #22](https://github.com/shlomoglik/hea-dogs-hotel/pull/22)

The app baseline is [814ce0f](https://github.com/shlomoglik/hea-dogs-hotel/commit/814ce0fbdfb167e2e9615c95b86a40d0b8375468). Migration references and the three added dog fields below refer to the [#22 candidate](https://github.com/shlomoglik/hea-dogs-hotel/commit/10e1221b04e6c9e4a273c7280e9223f37c20e5d7). This audit compares the owner's verified blank current form with the app and the reviewed two-layout mapping. It uses public-safe field categories only. We did not open responses or inspect any workbook rows. A historical column establishes a place to store a value. It does not establish whether the old form required it. Historical form requirements are unverified throughout. Neither the table nor the tests authorize a change in collection policy.

## Contact and stay

In the tables, C and H refer to the current and historical layouts. “Absent” means no dedicated input in the reviewed form or no dedicated cell in that layout. The app stores contact and dog snapshots with each request. The first booking initializes a missing profile. Later booking edits do not silently change the profile. Dog changes do not rewrite older snapshots.

| Field | Blank current form | C / H | HEA screen, server check and storage | Planner and blanks |
| --- | --- | --- | --- | --- |
| Owner name | Required | C / C | Profile and booking, required trimmed text 1–160 characters, saved as `ownerName` and shown in detail | Same validation, missing goes to review |
| Identity number | Required | D / D | Profile and booking, **optional** string up to 40 characters. Leading zeros survive. Excluded from the staff booking list | Optional, string preserved. An identity number never establishes ownership |
| Mobile | Required | E / E | Profile and booking, required `phone`, 5–32 characters with at least five digits and supported phone punctuation. The app does not verify mobile ownership | Same validation, retained as text |
| Email | Required | F / F | Read-only account value. The server uses the signed-in identity, rejects a supplied email and stores its own value. No verified-email gate for ordinary booking | Must match a reviewed account binding after case and whitespace normalization. Missing or mismatched bindings require review |
| Arrival date | Required | G / G | Booking `startDate` required. Israeli calendar day, no past new requests | ISO or day/month/year, check partition and status |
| Approximate arrival time | Optional | H / H | Booking `sHour`, minute precision, optional on multi-day requests | Blank stays unknown. Supplied local clock must resolve uniquely |
| Departure date | Required | I / I | Booking `endDate` required, cannot precede arrival | Same date formats. Historical departure must precede the agreed partition day |
| Approximate departure time | Optional | J / J | Booking `eHour`. Same-day visits require both times and a strictly later departure | Missing multi-day time stays unknown. Invalid or ambiguous clocks require review |
| Behavior with people and other dogs | Required | P / T notes | **Gap.** The booking has one optional general notes box. No separate behavior prompt or required marker. Both UI and server allow empty notes. Original `notes` text up to 2,000 characters is stored and shown | Retain original text including newlines and spaces. A blank cannot establish that a question was answered, and general notes cannot prove behavior was assessed |
| Agreement choice | Required checkbox | Q / U indication | The configured locale-specific offer controls the checkbox. Required only when policy says so. If policy is absent, HEA permits submission without acknowledgement. Drafts cannot establish consent. Acknowledgement stores language, version, digest and server time and opens the corresponding text | Private legacy indication only, including blanks. No imported acknowledgement, signature or substitute timestamp |

The request must identify one or more distinct owned dogs. HEA permits multiple selections per stay. Each source row represents a single pet, with no automatic grouping. [Date flags](../src/lib/api/restrictions.ts) are checked on submission and staff approval. Weekly reception hours and appointment-only windows are tracked separately in #8.

## Dog and care

| Field | Blank current form | C / H | HEA screen and stored dog snapshot | Planner and blanks |
| --- | --- | --- | --- | --- |
| Name | Required | K / K | Dog form, required `dogName`, trimmed 1–160. Selected by ID | Missing name requires review |
| Sex and sterilization choice | Optional | L / L | **Required** `dogGender` with four existing sex/sterilization codes | Only reviewed mappings accepted. Unknown or unmapped blank goes to review |
| Breed | Optional | M / M | **Required** free text `dogBread`, original field spelling, trimmed 1–160 | Missing value requires review. No inferred breed |
| Age | Optional | N / N | **Required** text `dogAge`, trimmed 1–160 | Missing value requires review. No calculated age or birthday |
| Appearance | Optional | O / O | Optional `dogPhysicalDescription` | Blank stays empty |
| Food instructions | Absent | — / P | Dog form, optional `feeding` | Original historical text only |
| Frequency | Absent | — / Q | Separate optional `feedingFrequency` in #22 | Historical text, never derived from food instructions |
| Amount | Absent | — / R | Separate optional `feedingAmount` in #22 | Historical text, no guessed units |
| Treats | Absent | — / S | Separate optional `treats` in #22 | Blank is unknown, never a denial or permission |
| Grooming instructions | Absent | — / V | Optional `grooming` | Historical text, separate from consent |
| Grooming indication | Absent | — / W | No customer assent field in HEA | Private legacy indication only. Never authorizes service |
| Other care | No dedicated field | — / — | Optional `care` on the dog. Separate from booking notes | Defaults to empty. No inferred medication or behavioral history |
| Medication packing | Instruction | — / — | No equivalent instruction verified. No response to store | No migration field |

Optional dog descriptions and care values accept text up to 2,000 characters each. Missing values read as empty strings. The base before #22 grouped feeding instructions. The #22 candidate adds separate fields to the dog editor, snapshot and detail view. This is a change in representation, without evidence that any real records were lost.

## Generated, private and unclassified fields

| Category | C / H | Handling |
| --- | --- | --- |
| Submitted at | A / A | Generated `createdAt` for new records. Planner converts an unambiguous Israeli timestamp to UTC and retains the source. No manufactured state history |
| Status | B / B | Draft or pending for new customer requests. Server checks transitions, permissions and revisions. Planner maps four reviewed states. Unknown goes to review. Archived stays are read-only for operations |
| Document reference | R / X | Private migration metadata only, opaque, no document fetch or link sharing |
| Edit reference | S / AD | Private migration metadata only. No new editing privilege |
| Auxiliary reference | — / Z | Opaque private value. Meaning unverified |
| Other unclassified values | — / Y, AA, AB, AC | Original cells kept privately. No inferred meaning, app control or customer-visible value |
| Stable row, person, pet and account keys | Reviewed mapping | Internal. UID comes from authentication for new requests. For migration, bindings and profile rows must be reviewed. Missing or ambiguous keys go to review |
| Audit, revision, staff notes, restriction decisions | App only | Internal. Never accepted as customer-controlled facts. No payment, price or occupancy terms inferred |

## Decisions before changing behavior

1. Confirm the minimum necessary identity information, who may see it, how long it may be retained and whether the booking must require it. Keep the current optional field until decided.
2. Confirm the required behavior prompt, whether one answer is needed per dog or per stay, and how to distinguish a blank from an explicit answer. Keep free-form notes intact.
3. Decide whether to permit incomplete dog profiles to match the optional fields, and how managers should resolve blanks. The current planner flags them for review.
4. Approve the exact medication-packing instruction and localized wording. Confirm same-day handling when approximate times are unknown.
5. Approve exact agreement versions separately by language, the required-policy setting and treatment of legacy evidence. The observed form uses a checkbox. No drawn signature or legal determination follows from this observation.

## Evidence

Review the [form](../src/lib/components/InvitationForm/InvitationForm.tsx), [contact fields](../src/lib/components/UserProfileForm/UserProfileForm.tsx), [dog editor](../src/lib/components/Dogs/DogForm/DogForm.tsx), [schemas](../src/lib/boarding/model.ts), [server writes](../src/lib/api/bookings.ts), [reads](../src/lib/api/records.ts) and [mapping](https://github.com/shlomoglik/hea-dogs-hotel/blob/10e1221b04e6c9e4a273c7280e9223f37c20e5d7/scripts/migration/decode.ts). [Synthetic input tests](https://github.com/shlomoglik/hea-dogs-hotel/blob/10e1221b04e6c9e4a273c7280e9223f37c20e5d7/scripts/migration/plan.test.ts) and the [emulator rehearsal](https://github.com/shlomoglik/hea-dogs-hotel/blob/10e1221b04e6c9e4a273c7280e9223f37c20e5d7/tests/e2e/migration.e2e.ts) cover both layouts. The [#22 root workflow](https://github.com/shlomoglik/hea-dogs-hotel/blob/10e1221b04e6c9e4a273c7280e9223f37c20e5d7/tests/e2e/booking.e2e.ts) also carries frequency, amount and treats from the editor into staff review. [Booking round trip](../tests/e2e/intake.e2e.ts) uses disposable local accounts. [Agreement tests](../tests/e2e/agreements.e2e.ts) check missing policy, fresh choice and historical evidence. No hosted behavior or source parity is claimed.
