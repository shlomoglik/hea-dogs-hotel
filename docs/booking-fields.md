# What the booking form collects

[Field audit #9](https://github.com/shlomoglik/hea-dogs-hotel/issues/9) · [Owner decisions](#decisions-before-changing-behavior) · [Synthetic evidence](#evidence)

This sanitized crosswalk compares the verified blank customer form with [master at 2aedd68](https://github.com/shlomoglik/hea-dogs-hotel/commit/2aedd68702604d63805a1ef66086c81dc8cca0fa). It includes the [migration mapping](migration.md) from [#22](https://github.com/shlomoglik/hea-dogs-hotel/pull/22) and the [emulator-only draft flow](mcp-emulator.md) from [#23](https://github.com/shlomoglik/hea-dogs-hotel/pull/23). The form, app and migration columns describe different evidence. A column in the historical layout cannot tell us whether an answer was required.

Only field categories and synthetic checks are used here. Historical form requirements, actual response coverage and import parity remain unverified. No responses, workbook rows or private links are needed for this review. The differences below do not change collection policy.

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

The request must identify one or more distinct owned dogs. HEA permits multiple selections per stay. Each source row represents a single pet, with no automatic grouping. [Date flags](../src/lib/api/restrictions.ts) are checked on submission and staff approval. [Opening hours #8](https://github.com/shlomoglik/hea-dogs-hotel/issues/8) is separate. [PR #27](https://github.com/shlomoglik/hea-dogs-hotel/pull/27) covers manager settings for regular and appointment-only windows, closures and exceptions. It leaves the booking picker, submission and approval behavior unchanged.

## Dog and care

| Field | Blank current form | C / H | HEA screen and stored dog snapshot | Planner and blanks |
| --- | --- | --- | --- | --- |
| Name | Required | K / K | Dog form, required `dogName`, trimmed 1–160. Selected by ID | Missing name requires review |
| Sex and sterilization choice | Optional | L / L | **Required** `dogGender` with four existing sex/sterilization codes | Only reviewed mappings accepted. Unknown or unmapped blank goes to review |
| Breed | Optional | M / M | **Required** free text `dogBread`, original field spelling, trimmed 1–160 | Missing value requires review. No inferred breed |
| Age | Optional | N / N | **Required** text `dogAge`, trimmed 1–160 | Missing value requires review. No calculated age or birthday |
| Appearance | Optional | O / O | Optional `dogPhysicalDescription` | Blank stays empty |
| Food instructions | Absent | — / P | Dog form, optional `feeding` | Original historical text only |
| Frequency | Absent | — / Q | Separate optional `feedingFrequency` | Historical text, never derived from food instructions |
| Amount | Absent | — / R | Separate optional `feedingAmount` | Historical text, no guessed units |
| Treats | Absent | — / S | Separate optional `treats` | Blank is unknown, never a denial or permission |
| Grooming instructions | Absent | — / V | Optional `grooming` | Historical text, separate from consent |
| Grooming indication | Absent | — / W | No customer assent field in HEA | Private legacy indication only. Never authorizes service |
| Other care | No dedicated field | — / — | Optional `care` on the dog. Separate from booking notes | Defaults to empty. No inferred medication or behavioral history |
| Medication packing | Instruction | — / — | No equivalent instruction verified. No response to store | No migration field |

Optional dog descriptions and care values accept text up to 2,000 characters each. Missing values read as empty strings. [PR #22](https://github.com/shlomoglik/hea-dogs-hotel/pull/22) added separate frequency, amount and treats fields to the dog editor, booking snapshot and detail view. The planner keeps historical values separate and leaves those fields empty for the current layout. No conclusion about real records follows from that mapping.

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

1. **Decide whether HEA needs an ID.** The form requires one and the app accepts a blank. Confirm the minimum information needed, who may see it and how long to retain it.
2. **Choose whether to ask about behavior per dog or per stay.** The form requires information about interactions with people and other dogs. Confirm the prompt and how to handle blanks. Existing general notes cannot establish an answer.
3. **Decide how to handle incomplete dog profiles.** The form allows blanks for breed, age and the sex and sterilization selection. The editor and server require them. Confirm whether to accept missing details and how managers should resolve them.
4. **Clarify same-day stays with unknown times.** Approximate times are optional on the form. HEA needs both times for a same-day stay. Confirm how appointment-only windows should be handled in [#8](https://github.com/shlomoglik/hea-dogs-hotel/issues/8).
5. **Approve medication instructions in both languages.** The form gives packing guidance. Equivalent wording for HEA is still undecided.
6. **Confirm the consent policy.** The form requires a checkbox and has no drawn signature field. [#15](https://github.com/shlomoglik/hea-dogs-hotel/issues/15) covers management of terms. Confirm the approved version in each language, when acknowledgement is mandatory and who may activate a version or change that policy. Keep [recorded agreement evidence](agreements.md) distinct from legacy indications. No legal determination or publication is implied.

[WhatsApp research #20](https://github.com/shlomoglik/hea-dogs-hotel/issues/20) describes editable Hebrew and English drafts in both directions. Opening a draft cannot establish that it was sent, change a booking or record consent. Messaging is outside this audit.

## Evidence

- Compare the [booking form](../src/lib/components/InvitationForm/InvitationForm.tsx), [contact fields](../src/lib/components/UserProfileForm/UserProfileForm.tsx) and [dog editor](../src/lib/components/Dogs/DogForm/DogForm.tsx) with the [schemas](../src/lib/boarding/model.ts) and [date checks](../src/lib/boarding/dates.ts). Follow [creation](../src/lib/api/customerBookings.ts), [edits and decisions](../src/lib/api/bookings.ts), [snapshot reads](../src/lib/api/records.ts) and the [staff list](../src/pages/api/admin/invitations/index.ts).
- The [intake tests](../tests/e2e/intake.e2e.ts) seed a synthetic draft through the API. From `/`, a customer signs in, opens the draft, submits and reloads it in Hebrew on mobile and English on desktop. The tests check rejected inputs, optional blanks, leading zeros, mixed-language text, request-specific contact and unchanged dog snapshots after a profile edit.
- The [root booking tests](../tests/e2e/booking.e2e.ts) carry frequency, amount and treats into staff review. [Agreement tests](../tests/e2e/agreements.e2e.ts) cover absent policy, fresh acknowledgement and historical evidence. The [local assistant tests](../tests/e2e/mcp.e2e.ts) leave submission and consent to the signed-in customer.
- Compare the [two-layout decoder](../scripts/migration/decode.ts) with [planner tests](../scripts/migration/plan.test.ts) and the [disposable emulator rehearsal](../tests/e2e/migration.e2e.ts). Use the [local checks](../AGENTS.md) with synthetic fixtures only.
